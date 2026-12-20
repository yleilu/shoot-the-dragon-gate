import { BudgetSpentError, nextStepAt } from './request-budget';
import { SEARCH_INTERVAL_MS } from './timeout-schedule';
import type { TonApi } from './ton-api';

// The search for a relayed message (architecture.md, *Chain reads*, time 2). Each time is in Unix
// milliseconds.

/** A message that the relay sent for a table: its hash and its expiry time. */
export interface RelayedMessage {
  readonly hash: string;
  readonly expiresAt: number;
}

interface StoredRelayed extends RelayedMessage {
  readonly searchAt: number;
}

const RELAYED_KEY = 'relayed';

/**
 * The relayed messages that wait in a table object. Every 3 s, the table object looks for a
 * transaction of the table in the trace of each message, found by the message hash. The transaction
 * of the player wallet comes first, so the table transaction shows that the message reached the
 * table. When the trace has it, or the expiry time passes, the table object reads the chain one time.
 */
export class RelayedSearch {
  private readonly storage: DurableObjectStorage;
  private readonly api: TonApi;

  /**
   * @param storage - The storage of the table object.
   * @param api - The TON HTTP API client.
   */
  constructor(storage: DurableObjectStorage, api: TonApi) {
    this.storage = storage;
    this.api = api;
  }

  private async stored(): Promise<StoredRelayed[]> {
    return (await this.storage.get<StoredRelayed[]>(RELAYED_KEY)) ?? [];
  }

  /**
   * Adds a relayed message. Its first search is 3 s later, or at its expiry time when that comes first.
   *
   * @param message - The hash and the expiry time of the message.
   * @param now - The current time.
   */
  async add({ hash, expiresAt }: RelayedMessage, now: number): Promise<void> {
    const others = (await this.stored()).filter((relayed) => relayed.hash !== hash);
    await this.storage.put<StoredRelayed[]>(RELAYED_KEY, [...others, { hash, expiresAt, searchAt: Math.min(now + SEARCH_INTERVAL_MS, expiresAt) }]);
  }

  /** The time of the next search, or null when no relayed message waits. */
  async nextAt(): Promise<number | null> {
    const times = (await this.stored()).map(({ searchAt }) => searchAt);

    return times.length === 0 ? null : Math.min(...times);
  }

  /**
   * Runs each due search. A message whose transaction the search found, or whose expiry time passed,
   * stops waiting. A failed search keeps the message: the next search or the expiry time decides. A
   * search that the request budget refused comes at the next budget step.
   *
   * @param now - The current time.
   * @param table - The raw address of the table.
   * @returns True when a message stopped waiting, so the table object reads the chain one time.
   */
  async run(now: number, table: string): Promise<boolean> {
    const due = (await this.stored()).filter(({ searchAt }) => searchAt <= now);
    const outcomes = await Promise.all(
      due.map(async ({ hash, expiresAt }): Promise<'done' | 'waiting' | 'refused'> => {
        if (now >= expiresAt) {
          return 'done';
        }

        const found = await this.api.findTraceTransaction(hash, table).catch((error: unknown) => {
          if (error instanceof BudgetSpentError) {
            return 'refused' as const;
          }

          console.error('The search for the relayed message %s failed: %o', hash, error);

          return null;
        });

        return found === 'refused' ? found : found === null ? 'waiting' : 'done';
      })
    );
    const hashesWith = (outcome: string): Set<string> => new Set(due.filter((_, index) => outcomes[index] === outcome).map(({ hash }) => hash));
    const doneHashes = hashesWith('done');
    const searched = hashesWith('waiting');
    const refused = hashesWith('refused');
    const searchAtOf = (relayed: StoredRelayed): number => {
      if (refused.has(relayed.hash)) {
        return Math.min(nextStepAt(now), relayed.expiresAt);
      }

      return searched.has(relayed.hash) ? Math.min(now + SEARCH_INTERVAL_MS, relayed.expiresAt) : relayed.searchAt;
    };
    // A wake can add a message during the searches, so the update starts from the stored list.
    const next = (await this.stored())
      .filter(({ hash }) => !doneHashes.has(hash))
      .map((relayed) => ({ ...relayed, searchAt: searchAtOf(relayed) }));
    await (next.length === 0 ? this.storage.delete(RELAYED_KEY) : this.storage.put<StoredRelayed[]>(RELAYED_KEY, next));

    return doneHashes.size > 0;
  }
}
