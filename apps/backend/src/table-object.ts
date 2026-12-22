import { Address } from '@ton/core';
import { minTon } from '@stdg/contracts-ts/src/fees';
import { DurableObject } from 'cloudflare:workers';
import { activeSocketsOf, activityOf, activityReportOf, nextGraceEndOf } from './activity';
import { RelayedSearch } from './chain-search';
import { nowMs } from './clock';
import { FeePriceCache, feePricesOfMessage } from './fee-prices';
import { BudgetSpentError, nextStepAt, RequestBudget } from './request-budget';
import { alarmMarginMs } from './latency';
import { PredictionStore } from './prediction-store';
import { FAILED_KEY, LAST_TIMEOUT_KEY, maintainerFieldOf, readStoredCopy, RETRY_KEY, TableReader } from './table-reader';
import { deadlineCheckAt, nextAlarmAt, READ_INTERVAL_MS, SEARCH_GRACE_MS, SEARCH_INTERVAL_MS, timeoutsStopped } from './timeout-schedule';
import { tonApiOf } from './ton-api';
import { BACKEND_VERSION } from './version';
import { maintainerWalletOf, WALLET_OBJECT_NAME } from './wallet-object';
import type { HelloMessage, LastTimeoutMessage, StateMessage } from '@stdg/backend-api';
import type { RelayedMessage } from './chain-search';
import type { DeadlineRetry, FailedTimeouts, LastTimeout, StoredMarker } from './timeout-schedule';
import type { TonApi } from './ton-api';
import type { WalletObject } from './wallet-object';

/** The close code and reason of a table WebSocket after a failed read of the first start (architecture.md, *Backend messages*). */
export const READ_FAILED_CLOSE = { code: 4001, reason: 'readFailed' } as const;

const MARKER_KEY = 'marker';
const SAMPLES_KEY = 'samples';
const READ_AT_KEY = 'readAt';

/**
 * The request budget of one table object in one 1 s step (architecture.md, *Request rate*). A read
 * takes 2 requests, so a search or a fee price read waits for a step with no read.
 */
export const TABLE_REQUESTS_PER_STEP = 2;

// The table object keeps the latest block lag samples only, so the storage value stays small.
// Provisional, not measured: 100 samples are 5 times the 20 samples that the 95th percentile needs.
const MAX_LAG_SAMPLES = 100;

/**
 * The table object of one GameTable (architecture.md, *Table object*). Its name is the raw address of
 * the table. It keeps a copy of the table state, reads the chain at the times of *Chain reads*, sends
 * a state message to each browser of the table through a hibernatable WebSocket, and sends each
 * Timeout of the table through the wallet object (*Timeout scheduling*, *In-flight marker*).
 */
export class TableObject extends DurableObject<Env> {
  private readonly budget: RequestBudget;
  private readonly pacedApi: TonApi;
  private readonly api: TonApi;
  private readonly feePrices: FeePriceCache;
  private readonly relayed: RelayedSearch;
  private readonly predictions: PredictionStore;
  private maintainerAddress: Address | null = null;
  private tableReader: TableReader | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.budget = new RequestBudget(TABLE_REQUESTS_PER_STEP);
    // The reads, the seqno reads and the sends count in the budget and never wait. The searches and the
    // fee price reads wait for a budget step with a request left.
    this.pacedApi = tonApiOf(env, this.budget);
    this.api = this.pacedApi.unpaced();
    this.feePrices = new FeePriceCache(ctx.storage, this.pacedApi);
    this.relayed = new RelayedSearch(ctx.storage, this.pacedApi);
    this.predictions = new PredictionStore(ctx.storage);
  }

  private get address(): string {
    const { name } = this.ctx.id;
    if (name === undefined) {
      throw new Error('A table object needs the table address as its name');
    }

    return name;
  }

  // The address of the maintainer wallet. The key derivation runs one time for each instance.
  private get maintainer(): Address {
    if (this.maintainerAddress === null) {
      this.maintainerAddress = maintainerWalletOf(this.env.MAINTAINER_SECRET_KEY).wallet.address;
    }

    return this.maintainerAddress;
  }

  // The chain read of the table. It needs the table address, so it starts at the first use.
  private get reader(): TableReader {
    if (this.tableReader === null) {
      this.tableReader = new TableReader({
        storage: this.ctx.storage,
        api: this.api,
        feePrices: this.feePrices,
        address: this.address,
        maintainer: this.maintainer,
        lobby: Address.parse(this.env.LOBBY_ADDRESS)
      });
    }

    return this.tableReader;
  }

  /**
   * Accepts the WebSocket of a browser, sends the hello message, reads the chain and sends the state.
   * When the first load of the table fails, it closes the WebSocket with 4001 (architecture.md, *TON
   * HTTP API*, **Failed reads**).
   */
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ activity: { openedAt: nowMs(), state: null } });
    const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
    server.send(JSON.stringify(hello));
    if ((await this.refresh()) === null && !(await this.reader.isLoaded())) {
      server.close(READ_FAILED_CLOSE.code, READ_FAILED_CLOSE.reason);
    }

    await this.scheduleAlarm();

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Wakes the table object. With a relayed message, the table object looks for its transaction every
   * 3 s, then reads the chain one time (architecture.md, *Chain reads*, time 2). With null, it reads
   * the chain one time now.
   *
   * @param message - The hash, the expiry time, the player wallet and the action of a relayed message, or null for one read only.
   */
  async wake(message: RelayedMessage | null): Promise<void> {
    if (message === null) {
      await this.refresh();
    } else {
      await this.relayed.add(message, nowMs());
      await this.predictRelayed(message);
    }

    await this.scheduleAlarm();
  }

  // A relayed Pass, Leave or Join of a table that can predict becomes a predicted message. A fault of
  // the prediction must not fail the relay.
  private async predictRelayed({ action, hash, wallet }: RelayedMessage): Promise<void> {
    if (action === null) {
      return;
    }

    try {
      const base = await this.reader.predictionBase();
      if (base !== null && (await this.predictions.addRelayed({ action, hash, player: wallet, sentAt: nowMs() }, base.copy, base.rules))) {
        await this.pushState();
      }
    } catch (error) {
      console.error('The prediction of the relayed message %s to table %s failed: %o', hash, this.address, error);
    }
  }

  // Ends the prediction of each relayed message whose search ended with no table transaction or with a
  // failed transaction before the table. Returns true when a list changed.
  private async endRelayedPredictions({ expired, refused }: Awaited<ReturnType<RelayedSearch['run']>>): Promise<boolean> {
    let changed = false;
    for (const hash of expired) {
      changed = (await this.predictions.endRelayed(hash, { reason: 'messageExpired' })) || changed;
    }
    for (const { hash, exitCode } of refused) {
      changed = (await this.predictions.endRelayed(hash, { reason: 'exitCode', exitCode })) || changed;
    }

    return changed;
  }

  /**
   * Runs at the alarm time. With an in-flight marker, the search or the re-check of the marker. Else
   * the read for the active browsers and the deadline check of *Timeout scheduling*. Only the alarm
   * sends a Timeout, and workerd runs one alarm at a time, so two Timeouts never start together.
   */
  override async alarm(): Promise<void> {
    const now = nowMs();
    const read = this.readOnce(now);
    const searched = await this.relayed.run(now, this.address);
    await this.reader.addSearched(searched);
    const ended = await this.endRelayedPredictions(searched);
    // A read sends the state message. Without a read, or after a failed read, the end sends it.
    if ((searched.read ? await read() : null) === null && ended) {
      await this.pushState();
    }

    const marker = await this.ctx.storage.get<StoredMarker>(MARKER_KEY);
    if (marker === undefined) {
      await this.runSchedule(now, read);
    } else {
      await this.checkMarker(marker, now, read);
    }
    if (this.activeSockets(now).length > 0) {
      const readAt = (await this.ctx.storage.get<number>(READ_AT_KEY)) ?? now;
      await this.feePrices.refresh(readAt + READ_INTERVAL_MS).catch((error: unknown) => console.error('The fee price read of table %s failed: %o', this.address, error));
    }

    await this.scheduleAlarm();
  }

  // One read for each alarm: a later call in the same alarm gets the result of the first read.
  private readOnce(now: number): () => Promise<number | null> {
    let result: Promise<number | null> | null = null;

    return () => {
      if (result === null) {
        result = this.alarmRead(now);
      }

      return result;
    };
  }

  // The WebSockets that count for the periodic read (architecture.md, *Idle connections*).
  private activeSockets(now: number): WebSocket[] {
    return activeSocketsOf(this.ctx.getWebSockets(), now);
  }

  // The read for the active browsers: at most one each 2 s, so an alarm for a search only reads
  // when the read of the browsers is due.
  private async browserRead(now: number, read: () => Promise<number | null>): Promise<void> {
    if (this.activeSockets(now).length === 0) {
      return;
    }

    const readAt = await this.ctx.storage.get<number>(READ_AT_KEY);
    if (readAt === undefined || now - readAt >= READ_INTERVAL_MS) {
      await read();
    }
  }

  /** The last Timeout to this table, from the storage, with no request to the chain. */
  async lastTimeout(): Promise<LastTimeoutMessage | null> {
    const lastTimeout = await this.ctx.storage.get<LastTimeout>(LAST_TIMEOUT_KEY);

    return maintainerFieldOf(undefined, lastTimeout, undefined).lastTimeout;
  }

  /**
   * The activity report is the only message of a browser (architecture.md, *Idle connections*). The
   * table object keeps its state in the attachment. An active report reads at once when the last read
   * is 2 s old or older. A report of the stored state changes nothing. The table object ignores each
   * other message.
   */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const state = activityReportOf(message);
    const activity = activityOf(socket.deserializeAttachment());
    if (state === null || activity === null || state === activity.state) {
      return;
    }

    socket.serializeAttachment({ activity: { ...activity, state } });
    if (state === 'active') {
      await this.browserRead(nowMs(), () => this.refresh());
    }

    await this.scheduleAlarm();
  }

  /** Sets the alarm again for the browsers that stay. The closed WebSocket is no longer in `getWebSockets()`. */
  override async webSocketClose(): Promise<void> {
    await this.scheduleAlarm();
  }

  // The read for the connected browsers, and the deadline check when its time came.
  private async runSchedule(now: number, read: () => Promise<number | null>): Promise<void> {
    const checkAt = await this.deadlineCheck();
    if (checkAt === null || now < checkAt) {
      await this.browserRead(now, read);

      return;
    }

    await this.timeoutStep(now, await read());
  }

  // *Timeout scheduling* steps 2 to 5. The read before this step gave the block time and the current
  // round. A new round has a later turn deadline, so a changed round sends nothing.
  private async timeoutStep(now: number, blockTime: number | null): Promise<void> {
    const [copy, failed, samples] = await Promise.all([
      readStoredCopy(this.ctx.storage),
      this.ctx.storage.get<FailedTimeouts>(FAILED_KEY),
      this.ctx.storage.get<number[]>(SAMPLES_KEY)
    ]);
    if (copy === undefined || copy.turnDeadlineMs === null || timeoutsStopped(failed, copy.roundId)) {
      return;
    }

    const deadlineMs = copy.turnDeadlineMs;
    if (blockTime !== null && blockTime < deadlineMs) {
      // The block time reaches the deadline about `deadlineMs - blockTime` later.
      const at = now + deadlineMs - blockTime + alarmMarginMs(samples ?? []);
      await this.ctx.storage.put<DeadlineRetry>(RETRY_KEY, { deadlineMs, at });

      return;
    }
    if (blockTime === null || !(await this.sendTimeout(copy.roundId, copy.playerOnTurn))) {
      await this.ctx.storage.put<DeadlineRetry>(RETRY_KEY, { deadlineMs, at: now + SEARCH_INTERVAL_MS });
    }
  }

  // *In-flight marker* steps 2 to 5: a search every 3 s until the re-check time, one last search at
  // that time, then the re-check.
  private async checkMarker(marker: StoredMarker, now: number, read: () => Promise<number | null>): Promise<void> {
    if (now < marker.searchAt) {
      // The alarm came for the read of a connected browser or for a relayed search.
      await this.browserRead(now, read);

      return;
    }

    // A failed search keeps the marker: the next search or the re-check decides.
    // The wallet transaction comes first. The table transaction in the trace of the message shows that
    // the Timeout reached the table, so the read after it sees the Timeout.
    let budgetSpent = false;
    const found = await this.pacedApi.findTraceTransaction(marker.hash, this.address).catch((error: unknown) => {
      if (error instanceof BudgetSpentError) {
        budgetSpent = true;
      } else {
        console.error('The search for the Timeout %s of table %s failed: %o', marker.hash, this.address, error);
      }

      return null;
    });
    if (found !== null) {
      await this.settle(marker, found.exitCode === null);
      // This read folds the Timeout. A failed Timeout adds to the count of *Failed Timeouts*. When a
      // relayed search read in the same alarm, a later read folds the Timeout: the stored copy keeps
      // the past turn deadline, so the deadline check comes at once.
      await read();

      return;
    }
    if (budgetSpent || now < marker.recheckAt) {
      // A search that the request budget refused comes at the next budget step, also the last one.
      const nextSearch = budgetSpent ? (this.budget.retryAt() ?? now + SEARCH_INTERVAL_MS) : now + SEARCH_INTERVAL_MS;
      const searchAt = now < marker.recheckAt ? Math.min(nextSearch, marker.recheckAt) : nextSearch;
      await this.ctx.storage.put<StoredMarker>(MARKER_KEY, { ...marker, searchAt });
      await this.browserRead(now, read);

      return;
    }

    await this.recheck(marker, now, read);
  }

  private async recheck(marker: StoredMarker, now: number, read: () => Promise<number | null>): Promise<void> {
    const later: StoredMarker = { ...marker, searchAt: now + SEARCH_INTERVAL_MS };
    if ((await read()) === null) {
      await this.ctx.storage.put(MARKER_KEY, later);

      return;
    }

    const [copy, failed] = await Promise.all([
      readStoredCopy(this.ctx.storage),
      this.ctx.storage.get<FailedTimeouts>(FAILED_KEY)
    ]);
    if (copy === undefined || copy.roundId !== marker.roundId || timeoutsStopped(failed, copy.roundId)) {
      await this.ctx.storage.delete(MARKER_KEY);

      return;
    }

    let seqno: number;
    try {
      seqno = await this.api.getWalletSeqno(this.maintainer.toRawString());
    } catch (error) {
      console.error('The seqno read for the Timeout %s of table %s failed: %o', marker.hash, this.address, error);
      await this.ctx.storage.put(MARKER_KEY, later);

      return;
    }
    if (seqno > marker.seqno) {
      // The message reached the chain. The next alarm runs *Timeout scheduling* again. The last
      // Timeout stays sent: the table object did not find the transaction of the table.
      await this.settle(marker, false);
      // No table transaction came for this message, so the predicted message expired.
      if (await this.predictions.removeTimeout(marker.roundId, 'messageExpired')) {
        await this.pushState();
      }
    } else if (!(await this.sendTimeout(marker.roundId, copy.playerOnTurn))) {
      await this.ctx.storage.put(MARKER_KEY, later);
    }
  }

  // Removes the marker and the deadline retry of a Timeout that reached the chain. Only the successful
  // transaction of the table for that Timeout makes its last Timeout confirmed (architecture.md, *State message*).
  private async settle(marker: StoredMarker, confirmed: boolean): Promise<void> {
    const lastTimeout = await this.ctx.storage.get<LastTimeout>(LAST_TIMEOUT_KEY);
    await this.ctx.storage.delete([MARKER_KEY, RETRY_KEY]);
    if (confirmed && lastTimeout !== undefined && lastTimeout.sentAt === marker.sentAt) {
      await this.ctx.storage.put<LastTimeout>(LAST_TIMEOUT_KEY, { ...lastTimeout, state: 'confirmed' });
    }
  }

  // Asks the wallet object to send a Timeout with the round id, and writes the in-flight marker. For
  // a table that can predict, the Timeout also becomes a predicted message of the player on turn, and
  // the browsers get a state message at once. Returns false when the send failed.
  private async sendTimeout(roundId: bigint, player: string | null): Promise<boolean> {
    let sent: Awaited<ReturnType<WalletObject['sendTimeout']>>;
    try {
      // The value pays the gas that the chain charges now, so fee prices 60 s old or older get a read first.
      const value = minTon('Timeout', feePricesOfMessage(await this.feePrices.get(true)));
      // The generated type of a binding to a class of this Worker is `DurableObjectNamespace<undefined>`,
      // so the class type comes from this cast.
      const wallets = this.env.WALLET as unknown as DurableObjectNamespace<WalletObject>;
      sent = await wallets.getByName(WALLET_OBJECT_NAME).sendTimeout({ table: this.address, roundId, value });
      const recheckAt = sent.expiresAt + SEARCH_GRACE_MS;
      const searchAt = Math.min(sent.sentAt + SEARCH_INTERVAL_MS, recheckAt);
      await this.ctx.storage.put<StoredMarker | LastTimeout>({
        [MARKER_KEY]: { hash: sent.hash, roundId, seqno: sent.seqno, sentAt: sent.sentAt, recheckAt, searchAt },
        [LAST_TIMEOUT_KEY]: { roundId, sentAt: sent.sentAt, state: 'sent' }
      });
    } catch (error) {
      console.error('The Timeout of round %s to table %s failed: %o', roundId.toString(), this.address, error);

      return false;
    }

    // The message is on its way: a fault of the prediction or of the push must not make a second Timeout.
    try {
      // A refresh during the send can fold a round that follows `roundId`. Then the Timeout is no prediction.
      const base = player === null ? null : await this.reader.predictionBase();
      if (player !== null && base !== null && base.copy.roundId === roundId) {
        await this.predictions.addTimeout({ hash: sent.hash, roundId, player, sentAt: sent.sentAt });
      }
      await this.pushState();
    } catch (error) {
      console.error('The prediction of the Timeout of round %s to table %s failed: %o', roundId.toString(), this.address, error);
    }

    return true;
  }

  // A read at an alarm. It also keeps one block lag sample (architecture.md, *Latency stats*).
  private async alarmRead(now: number): Promise<number | null> {
    const blockTime = await this.refresh();
    if (blockTime !== null) {
      const samples = (await this.ctx.storage.get<number[]>(SAMPLES_KEY)) ?? [];
      await this.ctx.storage.put(SAMPLES_KEY, [...samples, now - blockTime].slice(-MAX_LAG_SAMPLES));
    }

    return blockTime;
  }

  // Reads the chain and sends the state message to each browser. Returns the block time, or null
  // after a failed read. A failed read sends nothing.
  private async refresh(): Promise<number | null> {
    await this.ctx.storage.put(READ_AT_KEY, nowMs());
    try {
      const state = await this.reader.read();
      this.sendToBrowsers(state);

      return state.blockTime;
    } catch (error) {
      console.error('The read of table %s failed: %o', this.address, error);

      return null;
    }
  }

  // Sends the state message from the storage to each browser at once, with no read of the chain.
  private async pushState(): Promise<void> {
    const state = await this.reader.storedState();
    if (state !== null) {
      this.sendToBrowsers(state);
    }
  }

  private sendToBrowsers(state: StateMessage): void {
    const text = JSON.stringify(state);
    this.ctx.getWebSockets().forEach((socket) => socket.send(text));
  }

  // The deadline check time of the stored copy (*Timeout scheduling* step 1), or null.
  private async deadlineCheck(): Promise<number | null> {
    const [copy, failed, retry, samples] = await Promise.all([
      readStoredCopy(this.ctx.storage),
      this.ctx.storage.get<FailedTimeouts>(FAILED_KEY),
      this.ctx.storage.get<DeadlineRetry>(RETRY_KEY),
      this.ctx.storage.get<number[]>(SAMPLES_KEY)
    ]);

    return copy === undefined
      ? null
      : deadlineCheckAt({
          turnDeadlineMs: copy.turnDeadlineMs,
          marginMs: alarmMarginMs(samples ?? []),
          retry,
          stopped: timeoutsStopped(failed, copy.roundId)
        });
  }

  private async scheduleAlarm(): Promise<void> {
    const [marker, checkAt, searchAt, lastReadAt] = await Promise.all([
      this.ctx.storage.get<StoredMarker>(MARKER_KEY),
      this.deadlineCheck(),
      this.relayed.nextAt(),
      this.ctx.storage.get<number>(READ_AT_KEY)
    ]);
    const now = nowMs();
    const browsers = this.activeSockets(now).length;
    // Old fee prices get their read in the next budget step.
    const feeAt = browsers > 0 && (await this.feePrices.isOld()) ? nextStepAt(now) : null;
    // A WebSocket in its grace time stops to count at the grace end, so the object checks again then.
    const graceEndAt = nextGraceEndOf(this.ctx.getWebSockets(), now);
    const next = nextAlarmAt({ now, browsers, lastReadAt, deadlineCheckAt: checkAt, marker, graceEndAt });
    const alarm = [next, searchAt, feeAt].reduce<number | null>(
      (earliest, at) => (at === null ? earliest : earliest === null ? at : Math.min(earliest, at)),
      null
    );
    if (alarm === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(alarm);
    }
  }
}
