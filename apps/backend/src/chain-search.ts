import { Address } from '@ton/core';
import { BudgetSpentError, nextStepAt } from './request-budget';
import { SEARCH_GRACE_MS, SEARCH_INTERVAL_MS } from './timeout-schedule';
import type { RelayHash, TraceRefusal } from './recent-events';
import type { TonApi } from './ton-api';

// The search for a relayed message (architecture.md, *Chain reads*, time 2). Each time is in Unix
// milliseconds.

/** The kinds of relayed message that a prediction covers. */
export type RelayedAction = 'pass' | 'leave' | 'join';

/**
 * A message that the relay sent for a table: its hash, its expiry time, the raw address of the player
 * wallet and its action (null for a message that no prediction covers, for example a deposit).
 */
export interface RelayedMessage {
  readonly hash: string;
  readonly expiresAt: number;
  readonly wallet: string;
  readonly action: RelayedAction | null;
}

/** The end of a search: the transaction of the table, a failed transaction before it, or nothing yet. */
type SearchEnd = { readonly kind: 'table'; readonly found: RelayHash } | { readonly kind: 'failed'; readonly refusal: TraceRefusal } | null;

interface StoredRelayed extends RelayedMessage {
  readonly searchAt: number;
}

const RELAYED_KEY = 'relayed';

// The time of the final search of a relayed message.
const endOf = ({ expiresAt }: { readonly expiresAt: number }): number => expiresAt + SEARCH_GRACE_MS;

/**
 * The relayed messages that wait in a table object. Every 3 s, the table object looks for a
 * transaction of the table in the trace of each message, found by the message hash. The transaction
 * of the player wallet comes first, so the table transaction shows that the message reached the
 * table. A failed transaction before the table, for example of the jetton wallet of the player, also
 * ends the search. When the trace has one of them, or the expiry time passes, the table object reads
 * the chain one time.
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
   * Adds a relayed message. Its first search is 3 s later, or 7 s after its expiry time when that comes first.
   *
   * @param message - The hash and the expiry time of the message.
   * @param now - The current time.
   */
  async add({ hash, expiresAt, wallet, action }: RelayedMessage, now: number): Promise<void> {
    const others = (await this.stored()).filter((relayed) => relayed.hash !== hash);
    await this.storage.put<StoredRelayed[]>(RELAYED_KEY, [
      ...others,
      { hash, expiresAt, wallet, action, searchAt: Math.min(now + SEARCH_INTERVAL_MS, endOf({ expiresAt })) }
    ]);
  }

  // The first transaction of the trace that is the table transaction or a failed transaction. A failed
  // transaction of the table is the table transaction: the read folds it as a refused transaction.
  private async searchEnd({ hash, wallet }: StoredRelayed, table: Address): Promise<SearchEnd> {
    const end = (await this.api.traceTransactions(hash)).find(({ account, exitCode }) => exitCode !== null || Address.parse(account).equals(table));
    if (end === undefined) {
      return null;
    }
    const { exitCode } = end;
    if (exitCode === null || Address.parse(end.account).equals(table)) {
      return { kind: 'table', found: { messageHash: end.inMessageHash ?? end.hash, relayHash: hash } };
    }

    return { kind: 'failed', refusal: { lt: end.lt, sender: wallet, exitCode, hash } };
  }

  /** The time of the next search, or null when no relayed message waits. */
  async nextAt(): Promise<number | null> {
    const times = (await this.stored()).map(({ searchAt }) => searchAt);

    return times.length === 0 ? null : Math.min(...times);
  }

  /**
   * Runs each due search. A message whose search ended stops waiting. A message also stops after the
   * final search, 7 s after its expiry time, so no message stops with no search after its expiry
   * time. A failed search before that time keeps the message. A search that the request budget
   * refused comes at the next budget step.
   *
   * @param now - The current time.
   * @param table - The raw address of the table.
   * @returns `read`: true when a message stopped waiting, so the table object reads the chain one
   *   time. `found`: the hash of the incoming message of each table transaction that the search found,
   *   with the hash that the relay returned. A failed table transaction is in it too, so the refused
   *   transaction holds the relay hash. `refused`: each failed transaction before the table, as a
   *   refused transaction of the table (architecture.md, *Chain reads*, time 2). `expired`: the hash of
   *   each message whose search ended with no transaction.
   */
  async run(
    now: number,
    table: string
  ): Promise<{
    readonly read: boolean;
    readonly found: readonly RelayHash[];
    readonly refused: readonly TraceRefusal[];
    readonly expired: readonly string[];
  }> {
    const due = (await this.stored()).filter(({ searchAt }) => searchAt <= now);
    const tableAddress = Address.parse(table);
    const found: RelayHash[] = [];
    const refusedBefore: TraceRefusal[] = [];
    const expired: string[] = [];
    const outcomes = await Promise.all(
      due.map(async (relayed): Promise<'done' | 'waiting' | 'refused'> => {
        const end: SearchEnd | 'refused' = await this.searchEnd(relayed, tableAddress).catch((error: unknown) => {
          if (error instanceof BudgetSpentError) {
            return 'refused' as const;
          }

          console.error('The search for the relayed message %s failed: %o', relayed.hash, error);

          return null;
        });
        if (end === 'refused') {
          return end;
        }
        if (end === null) {
          if (now < endOf(relayed)) {
            return 'waiting';
          }

          expired.push(relayed.hash);

          return 'done';
        }
        if (end.kind === 'table') {
          found.push(end.found);
        } else {
          refusedBefore.push(end.refusal);
        }

        return 'done';
      })
    );
    const hashesWith = (outcome: string): Set<string> => new Set(due.filter((_, index) => outcomes[index] === outcome).map(({ hash }) => hash));
    const doneHashes = hashesWith('done');
    const searched = hashesWith('waiting');
    const refused = hashesWith('refused');
    const searchAtOf = (relayed: StoredRelayed): number => {
      if (refused.has(relayed.hash)) {
        // After the final search time, the refused final search comes at the next budget step.
        return endOf(relayed) > now ? Math.min(nextStepAt(now), endOf(relayed)) : nextStepAt(now);
      }

      return searched.has(relayed.hash) ? Math.min(now + SEARCH_INTERVAL_MS, endOf(relayed)) : relayed.searchAt;
    };
    // A wake can add a message during the searches, so the update starts from the stored list.
    const next = (await this.stored())
      .filter(({ hash }) => !doneHashes.has(hash))
      .map((relayed) => ({ ...relayed, searchAt: searchAtOf(relayed) }));
    await (next.length === 0 ? this.storage.delete(RELAYED_KEY) : this.storage.put<StoredRelayed[]>(RELAYED_KEY, next));

    return { read: doneHashes.size > 0, found, refused: refusedBefore, expired };
  }
}
