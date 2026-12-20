import { DurableObject } from 'cloudflare:workers';
import { nowMs } from './clock';
import { FeePriceCache } from './fee-prices';
import { isNotReady, readTableCopy, readTableVersion, readUpkeepCopy } from './reads';
import { foldTransactions, tableStateOf, tableTransactionOf } from './table-fold';
import { tonApiOf } from './ton-api';
import { BACKEND_VERSION } from './version';
import type { HelloMessage, StateMessage } from '@stdg/backend-api';
import type { TableCopy } from './table-fold';
import type { TonApi } from './ton-api';

/** While a browser is connected, the table object reads the chain about every 2 s (architecture.md, *Chain reads*). */
export const READ_INTERVAL_MS = 2_000;

// WIP not final: docs/specs/architecture.md Latency stats, tracked in M4 — the alarm margin is always the default margin, with no block lag sample
/** The alarm margin until 20 samples of the block lag exist (architecture.md, *Latency stats*). */
export const DEFAULT_ALARM_MARGIN_MS = 1_500;
// WIP end: docs/specs/architecture.md Latency stats

/** The status of a table for the table object (versioning.md, *Checks of the backend*). */
type TableStatus = StateMessage['tableStatus'];

const COPY_KEY = 'copy';
const STATUS_KEY = 'status';

const [BACKEND_MAJOR, BACKEND_MINOR] = BACKEND_VERSION.split('.').map(Number);

interface AlarmInputs {
  readonly now: number;
  readonly browsers: number;
  readonly turnDeadlineMs: number | null;
}

/**
 * The alarm rule (architecture.md, *Chain reads*): with a connected browser, the next read is 2 s
 * later. With a pending turn deadline, the alarm is the earliest of that time and the turn deadline
 * plus the alarm margin. With nothing pending, no alarm.
 *
 * @param inputs - The current time, the number of connected browsers and the pending turn deadline.
 * @returns The alarm time in Unix milliseconds, or null for no alarm.
 */
export const nextAlarmAt = ({ now, browsers, turnDeadlineMs }: AlarmInputs): number | null => {
  const times: number[] = browsers > 0 ? [now + READ_INTERVAL_MS] : [];
  // WIP not final: docs/specs/architecture.md Timeout scheduling, tracked in M4 — a passed turn deadline sets no alarm and sends no Timeout yet
  if (turnDeadlineMs !== null && turnDeadlineMs + DEFAULT_ALARM_MARGIN_MS > now) {
    times.push(turnDeadlineMs + DEFAULT_ALARM_MARGIN_MS);
  }
  // WIP end: docs/specs/architecture.md Timeout scheduling

  return times.length === 0 ? null : Math.min(...times);
};

/**
 * The table object of one GameTable (architecture.md, *Table object*). Its name is the raw address of
 * the table. It keeps a copy of the table state, reads the chain at the times of *Chain reads* and
 * sends a state message to each browser of the table through a hibernatable WebSocket.
 */
export class TableObject extends DurableObject<Env> {
  private readonly api: TonApi;
  private readonly feePrices: FeePriceCache;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.api = tonApiOf(env);
    this.feePrices = new FeePriceCache(ctx.storage, this.api);
  }

  private get address(): string {
    const { name } = this.ctx.id;
    if (name === undefined) {
      throw new Error('A table object needs the table address as its name');
    }

    return name;
  }

  /** Accepts the WebSocket of a browser, sends the hello message, reads the chain and sends the state. */
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
    server.send(JSON.stringify(hello));
    await this.refresh();

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Wakes the table object for one read of the chain.
   *
   * @param message - The hash and the expiry time of a relayed message, or null for one read only.
   */
  async wake(message: { readonly hash: string; readonly expiresAt: number } | null): Promise<void> {
    // WIP not final: docs/specs/architecture.md Chain reads time 2, tracked in M4 — no search every 3 s for the relayed message yet
    void message;
    await this.refresh();
    // WIP end: docs/specs/architecture.md Chain reads time 2
  }

  /** Runs at the alarm time: one read of the chain. */
  override async alarm(): Promise<void> {
    await this.refresh();
  }

  /** A browser sends no message to the table object, so the table object ignores each message. */
  override async webSocketMessage(): Promise<void> {}

  /** Sets the alarm again for the browsers that stay. The closed WebSocket is no longer in `getWebSockets()`. */
  override async webSocketClose(): Promise<void> {
    await this.scheduleAlarm(this.ctx.getWebSockets().length);
  }

  // Reads the chain, sends the state message to each browser and sets the alarm. A failed read sends
  // nothing, and the alarm rule still applies with the stored copy.
  private async refresh(): Promise<void> {
    try {
      const state = JSON.stringify(await this.read());
      this.ctx.getWebSockets().forEach((socket) => socket.send(state));
    } catch (error) {
      console.error('The read of table %s failed: %o', this.address, error);
    }

    await this.scheduleAlarm(this.ctx.getWebSockets().length);
  }

  private async read(): Promise<StateMessage> {
    const tableStatus = await this.status();
    if (tableStatus !== 'notReady') {
      await this.readCopy(tableStatus);
    }

    const [blockTime, feePrices] = await Promise.all([this.api.getBlockTime(), this.feePrices.get()]);
    // A later read can store a newer copy during the waits above. So the message takes the stored
    // copy after the last wait, and a read that ends last never sends an older state.
    const copy = await this.ctx.storage.get<TableCopy>(COPY_KEY);

    return {
      kind: 'state',
      table: copy !== undefined && tableStatus === 'ready' ? tableStateOf(copy) : null,
      tableStatus,
      blockTime,
      feePrices,
      // WIP not final: docs/specs/architecture.md State message, tracked in M4 — no last Timeout and no state Timeout failing yet
      maintainer: { lastTimeout: null, timeoutFailing: null }
      // WIP end: docs/specs/architecture.md State message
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

  // Reads the account of the table. When its last lt changed, folds the new transactions into the copy
  // (architecture.md, *Chain reads*). At the first start, reads the copy from the getters. An
  // out-of-date table gets only its upkeep values, from the upkeep getter.
  private async readCopy(status: 'ready' | 'outOfDate'): Promise<void> {
    const stored = await this.ctx.storage.get<TableCopy>(COPY_KEY);
    const copy = stored === undefined ? await this.firstCopy(status) : await this.laterCopy(stored, status);
    await this.storeNewer(copy);
  }

  // Two reads can run at the same time: the object accepts a new call while a read waits for the TON
  // HTTP API. A read that ends last can hold an older copy. So the object stores a copy only when its
  // last applied lt is higher than the lt of the stored copy. The object runs no other call between
  // the get and the put, so the check and the put are one step.
  private async storeNewer(copy: TableCopy): Promise<void> {
    const stored = await this.ctx.storage.get<TableCopy>(COPY_KEY);
    if (stored === undefined || copy.lastLt > stored.lastLt) {
      await this.ctx.storage.put(COPY_KEY, copy);
    }
  }

  private firstCopy(status: 'ready' | 'outOfDate'): Promise<TableCopy> {
    return status === 'ready' ? readTableCopy(this.api, this.address) : readUpkeepCopy(this.api, this.address);
  }

  private async laterCopy(stored: TableCopy, status: 'ready' | 'outOfDate'): Promise<TableCopy> {
    const { lastLt } = await this.api.getAccountState(this.address);
    if (lastLt <= stored.lastLt) {
      return stored;
    }
    if (status === 'outOfDate') {
      return readUpkeepCopy(this.api, this.address);
    }

    const transactions = await this.api.getTransactions(this.address, stored.lastLt);

    return foldTransactions(stored, transactions.map(tableTransactionOf));
  }

  private async scheduleAlarm(browsers: number): Promise<void> {
    const copy = await this.ctx.storage.get<TableCopy>(COPY_KEY);
    const alarm = nextAlarmAt({ now: nowMs(), browsers, turnDeadlineMs: copy === undefined ? null : copy.turnDeadlineMs });
    if (alarm === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(alarm);
    }
  }
}
