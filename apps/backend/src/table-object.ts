import { minTon } from '@stdg/contracts-ts/src/fees';
import { DurableObject } from 'cloudflare:workers';
import { RelayedSearch } from './chain-search';
import { nowMs } from './clock';
import { FeePriceCache, feePricesOfMessage } from './fee-prices';
import { alarmMarginMs } from './latency';
import { isNotReady, readTableCopy, readTableVersion, readUpkeepCopy } from './reads';
import { foldTransactions, tableStateOf, tableTransactionOf } from './table-fold';
import {
  countFailedTimeouts,
  deadlineCheckAt,
  failedTimeoutsOf,
  nextAlarmAt,
  READ_INTERVAL_MS,
  SEARCH_INTERVAL_MS,
  timeoutsStopped
} from './timeout-schedule';
import { tonApiOf } from './ton-api';
import { BACKEND_VERSION } from './version';
import { maintainerWalletOf, WALLET_OBJECT_NAME } from './wallet-object';
import type { Address } from '@ton/core';
import type { HelloMessage, MaintainerField, StateMessage } from '@stdg/backend-api';
import type { RelayedMessage } from './chain-search';
import type { TableCopy } from './table-fold';
import type { DeadlineRetry, FailedTimeout, FailedTimeouts, LastTimeout, StoredMarker } from './timeout-schedule';
import type { TonApi } from './ton-api';
import type { WalletObject } from './wallet-object';

/** The status of a table for the table object (versioning.md, *Checks of the backend*). */
type TableStatus = StateMessage['tableStatus'];

const COPY_KEY = 'copy';
const STATUS_KEY = 'status';
const MARKER_KEY = 'marker';
const FAILED_KEY = 'failed';
const LAST_TIMEOUT_KEY = 'lastTimeout';
const RETRY_KEY = 'retry';
const SAMPLES_KEY = 'samples';
const READ_AT_KEY = 'readAt';

// The table object keeps the latest block lag samples only, so the storage value stays small.
// Provisional, not measured: 100 samples are 5 times the 20 samples that the 95th percentile needs.
const MAX_LAG_SAMPLES = 100;

const [BACKEND_MAJOR, BACKEND_MINOR] = BACKEND_VERSION.split('.').map(Number);

const maintainerFieldOf = (
  copy: TableCopy | undefined,
  lastTimeout: LastTimeout | undefined,
  failed: FailedTimeouts | undefined
): MaintainerField => ({
  lastTimeout:
    lastTimeout === undefined
      ? null
      : { roundId: lastTimeout.roundId.toString(), sentAt: lastTimeout.sentAt, state: lastTimeout.state },
  timeoutFailing:
    copy !== undefined && failed !== undefined && timeoutsStopped(failed, copy.roundId) ? { exitCode: failed.lastExitCode } : null
});

/**
 * The table object of one GameTable (architecture.md, *Table object*). Its name is the raw address of
 * the table. It keeps a copy of the table state, reads the chain at the times of *Chain reads*, sends
 * a state message to each browser of the table through a hibernatable WebSocket, and sends each
 * Timeout of the table through the wallet object (*Timeout scheduling*, *In-flight marker*).
 */
export class TableObject extends DurableObject<Env> {
  private readonly api: TonApi;
  private readonly feePrices: FeePriceCache;
  private readonly relayed: RelayedSearch;
  private maintainerAddress: Address | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.api = tonApiOf(env);
    this.feePrices = new FeePriceCache(ctx.storage, this.api);
    this.relayed = new RelayedSearch(ctx.storage, this.api);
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

  /** Accepts the WebSocket of a browser, sends the hello message, reads the chain and sends the state. */
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
    server.send(JSON.stringify(hello));
    await this.refresh();
    await this.scheduleAlarm();

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Wakes the table object. With a relayed message, the table object looks for its transaction every
   * 3 s, then reads the chain one time (architecture.md, *Chain reads*, time 2). With null, it reads
   * the chain one time now.
   *
   * @param message - The hash and the expiry time of a relayed message, or null for one read only.
   */
  async wake(message: RelayedMessage | null): Promise<void> {
    if (message === null) {
      await this.refresh();
    } else {
      await this.relayed.add(message, nowMs());
    }

    await this.scheduleAlarm();
  }

  /**
   * Runs at the alarm time. With an in-flight marker, the search or the re-check of the marker. Else
   * the read for the connected browsers and the deadline check of *Timeout scheduling*. Only the alarm
   * sends a Timeout, and workerd runs one alarm at a time, so two Timeouts never start together.
   */
  override async alarm(): Promise<void> {
    const now = nowMs();
    const read = this.readOnce(now);
    if (await this.relayed.run(now, this.address)) {
      await read();
    }

    const marker = await this.ctx.storage.get<StoredMarker>(MARKER_KEY);
    if (marker === undefined) {
      await this.runSchedule(now, read);
    } else {
      await this.checkMarker(marker, now, read);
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

  // The read for the connected browsers: at most one each 2 s, so an alarm for a search only reads
  // when the read of the browsers is due.
  private async browserRead(now: number, read: () => Promise<number | null>): Promise<void> {
    if (this.ctx.getWebSockets().length === 0) {
      return;
    }

    const readAt = await this.ctx.storage.get<number>(READ_AT_KEY);
    if (readAt === undefined || now - readAt >= READ_INTERVAL_MS) {
      await read();
    }
  }

  /** A browser sends no message to the table object, so the table object ignores each message. */
  override async webSocketMessage(): Promise<void> {}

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
      this.ctx.storage.get<TableCopy>(COPY_KEY),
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
    if (blockTime === null || !(await this.sendTimeout(copy.roundId))) {
      await this.ctx.storage.put<DeadlineRetry>(RETRY_KEY, { deadlineMs, at: now + SEARCH_INTERVAL_MS });
    }
  }

  // *In-flight marker* steps 2 to 5: a search every 3 s until the re-check time, then the re-check.
  private async checkMarker(marker: StoredMarker, now: number, read: () => Promise<number | null>): Promise<void> {
    if (now >= marker.recheckAt) {
      await this.recheck(marker, now, read);

      return;
    }
    if (now < marker.searchAt) {
      // The alarm came for the read of a connected browser or for a relayed search.
      await this.browserRead(now, read);

      return;
    }

    // A failed search keeps the marker: the next search or the re-check decides.
    // The wallet transaction comes first. The table transaction in the trace of the message shows that
    // the Timeout reached the table, so the read after it sees the Timeout.
    const found = await this.api.findTraceTransaction(marker.hash, this.address).catch((error: unknown) => {
      console.error('The search for the Timeout %s of table %s failed: %o', marker.hash, this.address, error);

      return null;
    });
    if (found === null) {
      await this.ctx.storage.put<StoredMarker>(MARKER_KEY, { ...marker, searchAt: Math.min(now + SEARCH_INTERVAL_MS, marker.recheckAt) });
      await this.browserRead(now, read);

      return;
    }

    await this.confirm(marker);
    // This read folds the Timeout. A failed Timeout adds to the count of *Failed Timeouts*. When a
    // relayed search read in the same alarm, a later read folds the Timeout: the stored copy keeps
    // the past turn deadline, so the deadline check comes at once.
    await read();
  }

  private async recheck(marker: StoredMarker, now: number, read: () => Promise<number | null>): Promise<void> {
    const later: StoredMarker = { ...marker, searchAt: now + SEARCH_INTERVAL_MS };
    if ((await read()) === null) {
      await this.ctx.storage.put(MARKER_KEY, later);

      return;
    }

    const [copy, failed] = await Promise.all([
      this.ctx.storage.get<TableCopy>(COPY_KEY),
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
      // The message reached the chain. The next alarm runs *Timeout scheduling* again.
      await this.confirm(marker);
    } else if (!(await this.sendTimeout(marker.roundId))) {
      await this.ctx.storage.put(MARKER_KEY, later);
    }
  }

  // Removes the marker and the deadline retry of a Timeout that reached the chain, and shows its last
  // Timeout as confirmed.
  private async confirm(marker: StoredMarker): Promise<void> {
    const lastTimeout = await this.ctx.storage.get<LastTimeout>(LAST_TIMEOUT_KEY);
    await this.ctx.storage.delete([MARKER_KEY, RETRY_KEY]);
    if (lastTimeout !== undefined && lastTimeout.sentAt === marker.sentAt) {
      await this.ctx.storage.put<LastTimeout>(LAST_TIMEOUT_KEY, { ...lastTimeout, state: 'confirmed' });
    }
  }

  // Asks the wallet object to send a Timeout with the round id, and writes the in-flight marker.
  // Returns false when the send failed.
  private async sendTimeout(roundId: bigint): Promise<boolean> {
    try {
      const value = minTon('Timeout', feePricesOfMessage(await this.feePrices.get()));
      // The generated type of a binding to a class of this Worker is `DurableObjectNamespace<undefined>`,
      // so the class type comes from this cast.
      const wallets = this.env.WALLET as unknown as DurableObjectNamespace<WalletObject>;
      const sent = await wallets.getByName(WALLET_OBJECT_NAME).sendTimeout({ table: this.address, roundId, value });
      const searchAt = Math.min(sent.sentAt + SEARCH_INTERVAL_MS, sent.expiresAt);
      await this.ctx.storage.put<StoredMarker | LastTimeout>({
        [MARKER_KEY]: { hash: sent.hash, roundId, seqno: sent.seqno, sentAt: sent.sentAt, recheckAt: sent.expiresAt, searchAt },
        [LAST_TIMEOUT_KEY]: { roundId, sentAt: sent.sentAt, state: 'sent' }
      });

      return true;
    } catch (error) {
      console.error('The Timeout of round %s to table %s failed: %o', roundId.toString(), this.address, error);

      return false;
    }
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
      const state = await this.read();
      const text = JSON.stringify(state);
      this.ctx.getWebSockets().forEach((socket) => socket.send(text));

      return state.blockTime;
    } catch (error) {
      console.error('The read of table %s failed: %o', this.address, error);

      return null;
    }
  }

  private async read(): Promise<StateMessage> {
    const tableStatus = await this.status();
    if (tableStatus !== 'notReady') {
      await this.readCopy(tableStatus);
    }

    const [blockTime, feePrices] = await Promise.all([this.api.getBlockTime(), this.feePrices.get()]);
    // A later read can store a newer copy during the waits above. So the message takes the stored
    // values after the last wait, and a read that ends last never sends an older state.
    const [copy, lastTimeout, failed] = await Promise.all([
      this.ctx.storage.get<TableCopy>(COPY_KEY),
      this.ctx.storage.get<LastTimeout>(LAST_TIMEOUT_KEY),
      this.ctx.storage.get<FailedTimeouts>(FAILED_KEY)
    ]);

    return {
      kind: 'state',
      table: copy !== undefined && tableStatus === 'ready' ? tableStateOf(copy) : null,
      tableStatus,
      blockTime,
      feePrices,
      maintainer: maintainerFieldOf(copy, lastTimeout, failed)
    };
  }

  // Reads get_version() at the first start (versioning.md, *Checks of the backend*). A table of
  // version 0.0.0 has no config yet, so the object keeps no status and reads the version again later.
  private async status(): Promise<TableStatus> {
    const stored = await this.ctx.storage.get<TableStatus>(STATUS_KEY);
    if (stored !== undefined) {
      return stored;
    }

    const version = await readTableVersion(this.api, this.address);
    if (isNotReady(version)) {
      return 'notReady';
    }

    const [major, minor] = version;
    const status: TableStatus = major === BACKEND_MAJOR && minor === BACKEND_MINOR ? 'ready' : 'outOfDate';
    await this.ctx.storage.put(STATUS_KEY, status);

    return status;
  }

  // Reads the account of the table. When its last lt changed, reads the new transactions: it folds
  // their events into the copy and finds the failed Timeouts (architecture.md, *Chain reads*). At the
  // first start, reads the copy from the getters. An out-of-date table gets only its upkeep values,
  // from the upkeep getter, and the table object reads no event of it.
  private async readCopy(status: 'ready' | 'outOfDate'): Promise<void> {
    const stored = await this.ctx.storage.get<TableCopy>(COPY_KEY);
    if (stored === undefined) {
      await this.storeNewer(status === 'ready' ? await readTableCopy(this.api, this.address) : await readUpkeepCopy(this.api, this.address), []);

      return;
    }

    const { lastLt } = await this.api.getAccountState(this.address);
    if (lastLt <= stored.lastLt) {
      return;
    }
    if (status === 'outOfDate') {
      await this.readUpkeep(stored);

      return;
    }

    const transactions = await this.api.getTransactions(this.address, stored.lastLt);
    await this.storeNewer(foldTransactions(stored, transactions.map(tableTransactionOf)), failedTimeoutsOf(transactions, this.maintainer));
  }

  // Reads the upkeep values first, then the transactions after the stored lt. The copy gets the lower
  // of the upkeep lt and the lt of the last transaction read. So a transaction after the upkeep read,
  // or after a full page, stays for the next read, and each failed Timeout counts one time.
  private async readUpkeep(stored: TableCopy): Promise<void> {
    const upkeep = await readUpkeepCopy(this.api, this.address);
    const transactions = await this.api.getTransactions(this.address, stored.lastLt);
    const lastReadLt = transactions.reduce((last, { lt }) => (lt > last ? lt : last), stored.lastLt);
    const lastLt = upkeep.lastLt < lastReadLt ? upkeep.lastLt : lastReadLt;
    const failures = failedTimeoutsOf(transactions, this.maintainer).filter(({ lt }) => lt <= lastLt);
    await this.storeNewer({ ...upkeep, lastLt }, failures);
  }

  // Two reads can run at the same time: the object accepts a new call while a read waits for the TON
  // HTTP API. A read that ends last can hold an older copy. So the object stores a copy only when its
  // last applied lt is higher than the lt of the stored copy. With the copy, it counts each failed
  // Timeout after the stored lt, so a failed Timeout counts one time only. The object runs no other
  // call between the gets and the put, so the check and the put are one step.
  private async storeNewer(copy: TableCopy, failures: readonly FailedTimeout[]): Promise<void> {
    const [stored, failed, retry] = await Promise.all([
      this.ctx.storage.get<TableCopy>(COPY_KEY),
      this.ctx.storage.get<FailedTimeouts>(FAILED_KEY),
      this.ctx.storage.get<DeadlineRetry>(RETRY_KEY)
    ]);
    if (stored !== undefined && copy.lastLt <= stored.lastLt) {
      return;
    }

    const found = failures.filter(({ lt }) => stored === undefined || lt > stored.lastLt);
    await this.ctx.storage.put<TableCopy | FailedTimeouts>({
      [COPY_KEY]: copy,
      [FAILED_KEY]: countFailedTimeouts(failed, copy.roundId, found)
    });
    // A retry time belongs to one turn deadline.
    if (retry !== undefined && retry.deadlineMs !== copy.turnDeadlineMs) {
      await this.ctx.storage.delete(RETRY_KEY);
    }
  }

  // The deadline check time of the stored copy (*Timeout scheduling* step 1), or null.
  private async deadlineCheck(): Promise<number | null> {
    const [copy, failed, retry, samples] = await Promise.all([
      this.ctx.storage.get<TableCopy>(COPY_KEY),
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
    const next = nextAlarmAt({ now: nowMs(), browsers: this.ctx.getWebSockets().length, lastReadAt, deadlineCheckAt: checkAt, marker });
    const alarm = next === null || searchAt === null ? (next ?? searchAt) : Math.min(next, searchAt);
    if (alarm === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(alarm);
    }
  }
}
