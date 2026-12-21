import { isNotReady, readTableConfig, readTableCopy, readTableVersion, readUpkeepCopy } from './reads';
import { foldTransactions, tableStateOf, tableTransactionOf } from './table-fold';
import { countFailedTimeouts, failedTimeoutsOf, timeoutsStopped } from './timeout-schedule';
import { BACKEND_VERSION } from './version';
import type { Address } from '@ton/core';
import type { MaintainerField, StateMessage, TableConfigMessage, TableVersionMessage } from '@stdg/backend-api';
import type { FeePriceCache } from './fee-prices';
import type { TableCopy } from './table-fold';
import type { DeadlineRetry, FailedTimeout, FailedTimeouts, LastTimeout } from './timeout-schedule';
import type { TonApi } from './ton-api';

/** The status of a table for the table object (versioning.md, *Checks of the backend*). */
type TableStatus = StateMessage['tableStatus'];

/** The storage key of the table copy. */
export const COPY_KEY = 'copy';
/** The storage key of the failed Timeouts of the current round id. */
export const FAILED_KEY = 'failed';
/** The storage key of the last Timeout to the table. */
export const LAST_TIMEOUT_KEY = 'lastTimeout';
/** The storage key of the retry time of a turn deadline. */
export const RETRY_KEY = 'retry';
const STATUS_KEY = 'status';
// WIP not final: docs/specs/architecture.md State message, tracked in M4 — the state message also carries the table config and version
const VERSION_KEY = 'version';
const CONFIG_KEY = 'config';
// WIP end: docs/specs/architecture.md State message

const [BACKEND_MAJOR, BACKEND_MINOR] = BACKEND_VERSION.split('.').map(Number);

/**
 * The maintainer field of a state message: the last Timeout to the table and the Timeout failing state.
 *
 * @param copy - The stored copy of the table.
 * @param lastTimeout - The last Timeout to the table.
 * @param failed - The failed Timeouts of a round id.
 * @returns The field, with each value of this table only.
 */
export const maintainerFieldOf = (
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

/** What a table reader needs: the storage of its table object, the TON HTTP API and the addresses. */
export interface TableReaderOptions {
  readonly storage: DurableObjectStorage;
  readonly api: TonApi;
  readonly feePrices: FeePriceCache;
  /** The raw table address. */
  readonly address: string;
  /** The address of the maintainer wallet. */
  readonly maintainer: Address;
}

/**
 * The chain read of a table object (architecture.md, *Chain reads*). It keeps the table copy and the
 * failed Timeouts in the storage of the table object, and gives the state message of the table.
 */
export class TableReader {
  private readonly storage: DurableObjectStorage;
  private readonly api: TonApi;
  private readonly feePrices: FeePriceCache;
  private readonly address: string;
  private readonly maintainer: Address;

  /** @param options - The storage, the TON HTTP API client, the fee price cache and the addresses. */
  constructor(options: TableReaderOptions) {
    this.storage = options.storage;
    this.api = options.api;
    this.feePrices = options.feePrices;
    this.address = options.address;
    this.maintainer = options.maintainer;
  }

  /**
   * Reads the chain, stores a newer copy and gives the state message.
   *
   * @returns The state message. A failed read throws.
   */
  async read(): Promise<StateMessage> {
    const tableStatus = await this.status();
    if (tableStatus !== 'notReady') {
      await this.readCopy(tableStatus);
    }

    const [blockTime, feePrices] = await Promise.all([this.api.getBlockTime(), this.feePrices.get()]);
    // A later read can store a newer copy during the waits above. So the message takes the stored
    // values after the last wait, and a read that ends last never sends an older state.
    const [copy, lastTimeout, failed, version, config] = await Promise.all([
      this.storage.get<TableCopy>(COPY_KEY),
      this.storage.get<LastTimeout>(LAST_TIMEOUT_KEY),
      this.storage.get<FailedTimeouts>(FAILED_KEY),
      this.storage.get<TableVersionMessage>(VERSION_KEY),
      this.storage.get<TableConfigMessage>(CONFIG_KEY)
    ]);

    return {
      kind: 'state',
      table: copy !== undefined && tableStatus === 'ready' ? tableStateOf(copy) : null,
      tableStatus,
      // WIP not final: docs/specs/architecture.md State message, tracked in M4 — the state message also carries the table config and version
      config: tableStatus === 'ready' ? (config ?? null) : null,
      version: tableStatus === 'notReady' ? null : (version ?? null),
      // WIP end: docs/specs/architecture.md State message
      blockTime,
      feePrices,
      maintainer: maintainerFieldOf(copy, lastTimeout, failed)
    };
  }

  // Reads get_version() at the first start (versioning.md, *Checks of the backend*). A table of
  // version 0.0.0 has no config yet, so the object keeps no status and reads the version again later.
  private async status(): Promise<TableStatus> {
    const stored = await this.storage.get<TableStatus>(STATUS_KEY);
    if (stored !== undefined) {
      return stored;
    }

    const version = await readTableVersion(this.api, this.address);
    if (isNotReady(version)) {
      return 'notReady';
    }

    const [major, minor, patch] = version;
    const status: TableStatus = major === BACKEND_MAJOR && minor === BACKEND_MINOR ? 'ready' : 'outOfDate';
    // WIP not final: docs/specs/architecture.md State message, tracked in M4 — the state message also carries the table config and version
    // The version and the config never change after the table is ready, so the object keeps them with the status.
    const config = status === 'ready' ? await readTableConfig(this.api, this.address) : null;
    const versionMessage: TableVersionMessage = { major, minor, patch };
    await this.storage.put<TableStatus | TableVersionMessage | TableConfigMessage>({
      [STATUS_KEY]: status,
      [VERSION_KEY]: versionMessage,
      ...(config === null ? {} : { [CONFIG_KEY]: config })
    });
    // WIP end: docs/specs/architecture.md State message

    return status;
  }

  // Reads the account of the table. When its last lt changed, reads the new transactions: it folds
  // their events into the copy and finds the failed Timeouts (architecture.md, *Chain reads*). At the
  // first start, reads the copy from the getters. An out-of-date table gets only its upkeep values,
  // from the upkeep getter, and the table object reads no event of it.
  private async readCopy(status: 'ready' | 'outOfDate'): Promise<void> {
    const stored = await this.storage.get<TableCopy>(COPY_KEY);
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
      this.storage.get<TableCopy>(COPY_KEY),
      this.storage.get<FailedTimeouts>(FAILED_KEY),
      this.storage.get<DeadlineRetry>(RETRY_KEY)
    ]);
    if (stored !== undefined && copy.lastLt <= stored.lastLt) {
      return;
    }

    const found = failures.filter(({ lt }) => stored === undefined || lt > stored.lastLt);
    await this.storage.put<TableCopy | FailedTimeouts>({
      [COPY_KEY]: copy,
      [FAILED_KEY]: countFailedTimeouts(failed, copy.roundId, found)
    });
    // A retry time belongs to one turn deadline.
    if (retry !== undefined && retry.deadlineMs !== copy.turnDeadlineMs) {
      await this.storage.delete(RETRY_KEY);
    }
  }
}
