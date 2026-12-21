import { JOINS_KEY, PREDICTED_KEY, PredictionStore, REMOVED_KEY } from './prediction-store';
import { rulesOf } from './prediction-rules';
import { resolveTransactions, withRemoved } from './predictions';
import { isNotReady, readTableConfig, readTableCopy, readTableVersion, readUpkeepCopy } from './reads';
import { EMPTY_RECENT, recentMessageOf, withRelayHashes, withTraceRefusals, withTransactions } from './recent-events';
import { foldTransactions, storedCopyOf, tableStateOf, tableTransactionOf } from './table-fold';
import { countFailedTimeouts, failedTimeoutsOf, timeoutsStopped } from './timeout-schedule';
import { BACKEND_VERSION } from './version';
import type { Address } from '@ton/core';
import type { FeePricesMessage, MaintainerField, StateMessage, TableConfigMessage, TableVersionMessage } from '@stdg/backend-api';
import type { FeePriceCache } from './fee-prices';
import type { TableRules } from './prediction-rules';
import type { PendingJoin, PredictedEntry, RemovedEntry } from './predictions';
import type { Recent, RelayHash, TraceRefusal } from './recent-events';
import type { TableCopy } from './table-fold';
import type { DeadlineRetry, FailedTimeout, FailedTimeouts, LastTimeout } from './timeout-schedule';
import type { TonApi, TonTransaction } from './ton-api';

/** The status of a table for the table object (versioning.md, *Checks of the backend*). */
type TableStatus = StateMessage['tableStatus'];

/** The storage key of the table copy. */
export const COPY_KEY = 'copy';

/**
 * Reads the stored table copy. A copy of an older backend gets its next seat key from its seats.
 *
 * @param storage - The storage of the table object.
 * @returns The copy, or undefined when the table has none.
 */
export const readStoredCopy = async (storage: DurableObjectStorage): Promise<TableCopy | undefined> => {
  const stored = await storage.get<Parameters<typeof storedCopyOf>[0]>(COPY_KEY);

  return stored === undefined ? undefined : storedCopyOf(stored);
};
/** The storage key of the failed Timeouts of the current round id. */
export const FAILED_KEY = 'failed';
/** The storage key of the last Timeout to the table. */
export const LAST_TIMEOUT_KEY = 'lastTimeout';
/** The storage key of the retry time of a turn deadline. */
export const RETRY_KEY = 'retry';
const STATUS_KEY = 'status';
const VERSION_KEY = 'version';
const CONFIG_KEY = 'config';
const RECENT_KEY = 'recent';
const BLOCK_TIME_KEY = 'blockTime';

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
  /** The address of GameLobby. Its failed messages to the table are no refused transactions. */
  readonly lobby: Address;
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
  private readonly lobby: Address;
  private readonly predictions: PredictionStore;

  /** @param options - The storage, the TON HTTP API client, the fee price cache and the addresses. */
  constructor(options: TableReaderOptions) {
    this.storage = options.storage;
    this.api = options.api;
    this.feePrices = options.feePrices;
    this.address = options.address;
    this.maintainer = options.maintainer;
    this.lobby = options.lobby;
    this.predictions = new PredictionStore(options.storage);
  }

  /**
   * Reads the chain, stores a newer copy and gives the state message.
   *
   * @returns The state message. A failed read throws.
   */
  async read(): Promise<StateMessage> {
    const tableStatus = await this.status();

    const [blockTime, feePrices] = await Promise.all([this.api.getBlockTime(), this.feePrices.get()]);
    // Two reads at the same time can finish in the other order: an older block time never replaces a newer one.
    if (blockTime > ((await this.storage.get<number>(BLOCK_TIME_KEY)) ?? 0)) {
      await this.storage.put(BLOCK_TIME_KEY, blockTime);
    }

    return this.stateOf(tableStatus, blockTime, feePrices);
  }

  /**
   * Gives the state message from the storage, with the stored block time and no request.
   *
   * @returns The state message, or null before the first read.
   */
  async storedState(): Promise<StateMessage | null> {
    const [tableStatus, blockTime] = await Promise.all([
      this.storage.get<TableStatus>(STATUS_KEY),
      this.storage.get<number>(BLOCK_TIME_KEY)
    ]);

    return tableStatus === undefined || blockTime === undefined ? null : this.stateOf(tableStatus, blockTime, await this.feePrices.get());
  }

  /** True when the stored status of the table is ready. */
  async isReady(): Promise<boolean> {
    return (await this.storage.get<TableStatus>(STATUS_KEY)) === 'ready';
  }

  /**
   * Gives the stored copy and the rules of a table that a prediction can start from.
   *
   * @returns The copy and the rules, or null when the status is not ready or no config is stored.
   */
  async predictionBase(): Promise<{ readonly copy: TableCopy; readonly rules: TableRules } | null> {
    const [copy, config] = await Promise.all([readStoredCopy(this.storage), this.storage.get<TableConfigMessage>(CONFIG_KEY)]);

    return (await this.isReady()) && copy !== undefined && config !== undefined ? { copy, rules: rulesOf(config) } : null;
  }

  // The state message from the stored values. A later read can store a newer copy during the waits
  // of `read`. So the message takes the stored values after the last wait, and a read that ends last
  // never sends an older state.
  private async stateOf(tableStatus: TableStatus, blockTime: number, feePrices: FeePricesMessage): Promise<StateMessage> {
    const [copy, lastTimeout, failed, version, config, recent] = await Promise.all([
      readStoredCopy(this.storage),
      this.storage.get<LastTimeout>(LAST_TIMEOUT_KEY),
      this.storage.get<FailedTimeouts>(FAILED_KEY),
      this.storage.get<TableVersionMessage>(VERSION_KEY),
      this.storage.get<TableConfigMessage>(CONFIG_KEY),
      this.storage.get<Recent>(RECENT_KEY)
    ]);
    const { prediction, removedPredictions } =
      tableStatus === 'ready' && copy !== undefined && config !== undefined
        ? await this.predictions.fieldOf(copy, rulesOf(config))
        : { prediction: null, removedPredictions: [] };

    return {
      kind: 'state',
      table: copy !== undefined && tableStatus === 'ready' ? tableStateOf(copy) : null,
      tableStatus,
      config: tableStatus === 'ready' ? (config ?? null) : null,
      version: tableStatus === 'notReady' ? null : (version ?? null),
      blockTime,
      feePrices,
      ...recentMessageOf(tableStatus === 'ready' ? (recent ?? EMPTY_RECENT) : EMPTY_RECENT),
      maintainer: maintainerFieldOf(copy, lastTimeout, failed),
      prediction,
      removedPredictions
    };
  }

  /** True after the first load stored the status of the table. A table that is not ready stores none. */
  async isLoaded(): Promise<boolean> {
    return (await this.storage.get<TableStatus>(STATUS_KEY)) !== undefined;
  }

  // The status of the table. At the first start, the first load reads get_version() (versioning.md,
  // *Checks of the backend*). A table of version 0.0.0 has no config yet, so the object stores nothing
  // and reads the version again later. Else it reads the config and the copy, and stores the status,
  // the version, the config and the copy together. A failed read of the first load throws and stores
  // nothing (architecture.md, *TON HTTP API*, **Failed reads**).
  private async status(): Promise<TableStatus> {
    const stored = await this.storage.get<TableStatus>(STATUS_KEY);
    if (stored !== undefined) {
      if (stored !== 'notReady') {
        await this.readCopy(stored);
      }

      return stored;
    }

    const version = await readTableVersion(this.api, this.address);
    if (isNotReady(version)) {
      return 'notReady';
    }

    const [major, minor, patch] = version;
    const status: TableStatus = major === BACKEND_MAJOR && minor === BACKEND_MINOR ? 'ready' : 'outOfDate';
    // The version and the config never change after the table is ready, so the object keeps them with the status.
    const [config, copy] = await Promise.all([
      status === 'ready' ? readTableConfig(this.api, this.address) : null,
      status === 'ready' ? readTableCopy(this.api, this.address) : readUpkeepCopy(this.api, this.address)
    ]);
    // A second first load can end during the reads above. The first one that ends stores its values.
    if ((await this.storage.get<TableStatus>(STATUS_KEY)) === undefined) {
      const versionMessage: TableVersionMessage = { major, minor, patch };
      await this.storage.put<TableStatus | TableVersionMessage | TableConfigMessage | TableCopy | FailedTimeouts>({
        [STATUS_KEY]: status,
        [VERSION_KEY]: versionMessage,
        ...(config === null ? {} : { [CONFIG_KEY]: config }),
        [COPY_KEY]: copy,
        [FAILED_KEY]: countFailedTimeouts(undefined, copy.roundId, [])
      });
    }

    return status;
  }

  // Reads the account of the table. When its last lt changed, reads the new transactions: it folds
  // their events into the copy and finds the failed Timeouts (architecture.md, *Chain reads*). An out-of-date table gets only its upkeep values,
  // from the upkeep getter, and the table object reads no event of it.
  private async readCopy(status: 'ready' | 'outOfDate'): Promise<void> {
    const stored = await readStoredCopy(this.storage);
    if (stored === undefined) {
      throw new Error(`Table ${this.address} has the status ${status} and no copy`);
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
    await this.storeNewer(foldTransactions(stored, transactions.map(tableTransactionOf)), failedTimeoutsOf(transactions, this.maintainer), transactions);
  }

  /**
   * Keeps the results of the trace search of the relayed messages (architecture.md, *Chain reads*,
   * time 2). The events and the refused transactions of a found table transaction then hold the relay
   * hash. Each failed transaction before the table becomes a refused transaction.
   *
   * @param searched - `found`: the hash of the incoming message of each found table transaction and its
   *   relay hash. `refused`: each failed transaction before the table.
   */
  async addSearched({ found, refused }: { readonly found: readonly RelayHash[]; readonly refused: readonly TraceRefusal[] }): Promise<void> {
    if (found.length === 0 && refused.length === 0) {
      return;
    }

    const recent = (await this.storage.get<Recent>(RECENT_KEY)) ?? EMPTY_RECENT;
    await this.storage.put<Recent>(RECENT_KEY, withTraceRefusals(withRelayHashes(recent, found), refused));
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
  private async storeNewer(copy: TableCopy, failures: readonly FailedTimeout[], transactions: readonly TonTransaction[] = []): Promise<void> {
    const [stored, failed, retry, recent, entries, joins, removed, config] = await Promise.all([
      readStoredCopy(this.storage),
      this.storage.get<FailedTimeouts>(FAILED_KEY),
      this.storage.get<DeadlineRetry>(RETRY_KEY),
      this.storage.get<Recent>(RECENT_KEY),
      this.storage.get<PredictedEntry[]>(PREDICTED_KEY),
      this.storage.get<PendingJoin[]>(JOINS_KEY),
      this.storage.get<RemovedEntry[]>(REMOVED_KEY),
      this.storage.get<TableConfigMessage>(CONFIG_KEY)
    ]);
    if (stored !== undefined && copy.lastLt <= stored.lastLt) {
      return;
    }

    const isNew = ({ lt }: { readonly lt: bigint }): boolean => stored === undefined || lt > stored.lastLt;
    const found = failures.filter(isNew);
    const folded = transactions.filter(isNew);
    // The predicted messages see the count of failed Timeouts before this fold: the match of a failed
    // Timeout counts it, and the put below stores the new count one time.
    const resolution =
      stored !== undefined && config !== undefined && ((entries?.length ?? 0) > 0 || (joins?.length ?? 0) > 0)
        ? resolveTransactions({ before: stored, transactions: folded, entries: entries ?? [], joins: joins ?? [], failed, maintainer: this.maintainer, rules: rulesOf(config) })
        : undefined;
    await this.storage.put<TableCopy | FailedTimeouts | Recent | PredictedEntry[] | PendingJoin[] | RemovedEntry[]>({
      [COPY_KEY]: copy,
      [FAILED_KEY]: countFailedTimeouts(failed, copy.roundId, found),
      ...(resolution === undefined
        ? {}
        : {
            [PREDICTED_KEY]: [...resolution.entries],
            [JOINS_KEY]: [...resolution.joins],
            [REMOVED_KEY]: withRemoved(removed ?? [], resolution.removed)
          }),
      ...(folded.length === 0 ? {} : { [RECENT_KEY]: withTransactions(recent ?? EMPTY_RECENT, folded, [this.maintainer, this.lobby]) })
    });
    // A retry time belongs to one turn deadline.
    if (retry !== undefined && retry.deadlineMs !== copy.turnDeadlineMs) {
      await this.storage.delete(RETRY_KEY);
    }
  }
}
