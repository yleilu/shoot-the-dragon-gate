import { lobbyEventsOf } from './lobby-events';
import { readLobbyTableList } from './lobby-tables';
import type { Address } from '@ton/core';
import type { OpenResultMessage } from '@stdg/backend-api';
import type { LobbyEvent } from './lobby-events';
import type { TonApi, TonTransaction } from './ton-api';

// The lobby data of the console object (architecture.md, *Console object*): the lobby table list and
// the open results, in the SQLite storage of the console object.

/** The console object keeps an open result for the open bounce window: 86400 s after its lobby transaction. */
const OPEN_WINDOW_MS = 86_400_000;
// The bound of a bounce whose failed table transaction the indexer does not show: 60 s after the
// bounce by the block time, or the 12th lookup. Provisional, not measured.
const BOUNCE_WAIT_MS = 60_000;
const BOUNCE_TRIES = 12;

/** One open result with the raw address of its opener. */
export interface StoredResult {
  readonly opener: string;
  readonly result: OpenResultMessage;
}

/** The facts of one lobby transaction, ready to store. */
interface Fold {
  readonly lt: bigint;
  readonly at: number;
  readonly tables: readonly string[];
  readonly results: readonly StoredResult[];
}

interface LobbyRow extends Record<string, SqlStorageValue> {
  lobby_lt: string | null;
  bounce_lt: string | null;
  bounce_tries: number;
}

/** What the lobby data needs: the SQL storage, the TON HTTP API, GameLobby and the wake of a table object. */
export interface ConsoleLobbyOptions {
  readonly sql: SqlStorage;
  readonly api: TonApi;
  readonly lobby: Address;
  /** Wakes the table object of a table that the fold added to the list. */
  readonly wake: (table: string) => Promise<void>;
}

/**
 * The lobby table list and the open results of the console object. At the first start, the list comes
 * from the getters, from the lt that the object read first. Then each read folds the transactions of
 * GameLobby after the stored lt.
 */
export class ConsoleLobby {
  private readonly sql: SqlStorage;
  private readonly api: TonApi;
  private readonly lobby: Address;
  private readonly wake: (table: string) => Promise<void>;

  /** @param options - The SQL storage, the TON HTTP API client, the GameLobby address and the wake. */
  constructor(options: ConsoleLobbyOptions) {
    this.sql = options.sql;
    this.api = options.api;
    this.lobby = options.lobby;
    this.wake = options.wake;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS lobby_tables (position INTEGER PRIMARY KEY AUTOINCREMENT, address TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS open_results (position INTEGER PRIMARY KEY AUTOINCREMENT, opener TEXT NOT NULL, at INTEGER NOT NULL, result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lobby_state (id INTEGER PRIMARY KEY CHECK (id = 1), lobby_lt TEXT, bounce_lt TEXT, bounce_tries INTEGER NOT NULL);
      INSERT OR IGNORE INTO lobby_state (id, bounce_tries) VALUES (1, 0);
    `);
  }

  /** The raw address of each lobby table, in the order of the list. */
  tables(): string[] {
    return this.sql
      .exec<{ address: string }>('SELECT address FROM lobby_tables ORDER BY position')
      .toArray()
      .map(({ address }) => address);
  }

  /**
   * True when the table is in the list: in the getter list of the first start, or from a folded `TableOpened`.
   *
   * @param address - The raw table address.
   */
  has(address: string): boolean {
    return this.sql.exec('SELECT 1 FROM lobby_tables WHERE address = ?', address).toArray().length > 0;
  }

  /** Each kept open result, in the order of the lobby transactions. */
  results(): StoredResult[] {
    return this.sql
      .exec<{ opener: string; result: string }>('SELECT opener, result FROM open_results ORDER BY position')
      .toArray()
      .map(({ opener, result }) => ({ opener, result: JSON.parse(result) as OpenResultMessage }));
  }

  private state(): LobbyRow {
    return this.sql.exec<LobbyRow>('SELECT lobby_lt, bounce_lt, bounce_tries FROM lobby_state WHERE id = 1').one();
  }

  /**
   * Reads the new transactions of GameLobby and folds them. At the first start, it first reads the list
   * with the getters. It wakes the table object of each table that the fold added.
   *
   * @param blockTime - The block time of this read, in Unix milliseconds.
   */
  async read(blockTime: number): Promise<void> {
    const lobby = this.lobby.toRawString();
    if (this.state().lobby_lt === null) {
      const { lastLt } = await this.api.getAccountState(lobby);
      const list = await readLobbyTableList(this.api, this.lobby);
      // Another read can build the list during the waits. The first list stays.
      if (this.state().lobby_lt === null) {
        list.forEach((table) => this.sql.exec('INSERT OR IGNORE INTO lobby_tables (address) VALUES (?)', table));
        this.sql.exec('UPDATE lobby_state SET lobby_lt = ? WHERE id = 1', lastLt.toString());
      }
    }

    const fromLt = BigInt(this.state().lobby_lt ?? '0');
    const { lastLt } = await this.api.getAccountState(lobby);
    if (lastLt > fromLt) {
      const { folds, blockedLt } = await this.foldsOf(await this.api.getTransactions(lobby, fromLt), blockTime);
      const added = this.store(folds, blockedLt);
      await Promise.all(added.map((table) => this.wake(table)));
    }
  }

  /**
   * Deletes each open result older than the open bounce window (86400 s) by the block time.
   *
   * @param blockTime - The block time of the read, in Unix milliseconds.
   */
  prune(blockTime: number): void {
    this.sql.exec('DELETE FROM open_results WHERE at < ?', blockTime - OPEN_WINDOW_MS);
  }

  // The folds of the transactions in the order of their lt, up to the first bounce whose failed table
  // transaction the indexer does not show yet. That bounce and each later transaction wait for a later read.
  private async foldsOf(
    transactions: readonly TonTransaction[],
    blockTime: number
  ): Promise<{ readonly folds: Fold[]; readonly blockedLt: bigint | null }> {
    const folds: Fold[] = [];
    for (const transaction of transactions) {
      const events = lobbyEventsOf(transaction);
      const results: StoredResult[] = [];
      for (const event of events) {
        const result = await this.resultOf(event, transaction, blockTime);
        if (result === 'blocked') {
          return { folds, blockedLt: transaction.lt };
        }
        if (result !== null) {
          results.push(result);
        }
      }

      const tables = events.flatMap((event) => (event.kind === 'opened' ? [event.table] : []));
      folds.push({ lt: transaction.lt, at: transaction.nowMs, tables, results });
    }

    return { folds, blockedLt: null };
  }

  private async resultOf(event: LobbyEvent, transaction: TonTransaction, blockTime: number): Promise<StoredResult | 'blocked' | null> {
    const queryId = event.queryId.toString();
    switch (event.kind) {
      case 'opened':
        return event.opener === null ? null : { opener: event.opener, result: { kind: 'opened', queryId, table: event.table } };
      case 'refused':
        return { opener: event.opener, result: { kind: 'refused', queryId, exitCode: event.exitCode } };
      case 'accepted':
        return { opener: event.opener, result: { kind: 'accepted', queryId, openedAt: event.openedAt } };
      case 'bounced': {
        // The exit code of a bounced deploy comes from the failed transaction of the table in the trace of the bounce.
        // A failed lookup counts as a lookup that found no table transaction.
        const failed = await this.api.findTraceTransaction(event.bounceHash, event.table).catch((error: unknown) => {
          console.error('The trace lookup of the bounce %s failed: %o', event.bounceHash, error);

          return null;
        });
        if (failed !== null && failed.exitCode !== null) {
          return { opener: event.opener, result: { kind: 'bounced', queryId, exitCode: failed.exitCode } };
        }

        // WIP not final: docs/specs/architecture.md Console object, tracked in M4 — a bounce whose failed table transaction is not indexed gets a null exit code
        const { bounce_lt: bounceLt, bounce_tries: tries } = this.state();
        const tried = bounceLt === transaction.lt.toString() ? tries + 1 : 1;
        if (failed === null && blockTime - transaction.nowMs <= BOUNCE_WAIT_MS && tried < BOUNCE_TRIES) {
          return 'blocked';
        }

        return { opener: event.opener, result: { kind: 'bounced', queryId, exitCode: null } };
        // WIP end: docs/specs/architecture.md Console object
      }
    }
  }

  // Stores the folds after the stored lt, and the lt of the last fold. With a blocked bounce, it counts
  // one more lookup of that bounce. The object runs no other call between the read of the lt and the
  // writes, so a fact counts one time only. Returns each table that the folds added to the list.
  private store(folds: readonly Fold[], blockedLt: bigint | null): string[] {
    const state = this.state();
    const fromLt = BigInt(state.lobby_lt ?? '0');
    const added: string[] = [];
    let lastLt = fromLt;
    folds
      .filter(({ lt }) => lt > fromLt)
      .forEach(({ lt, at, tables, results }) => {
        tables.forEach((table) => {
          if (this.sql.exec('INSERT OR IGNORE INTO lobby_tables (address) VALUES (?)', table).rowsWritten > 0) {
            added.push(table);
          }
        });
        results.forEach(({ opener, result }) => {
          this.sql.exec('INSERT INTO open_results (opener, at, result) VALUES (?, ?, ?)', opener, at, JSON.stringify(result));
        });
        lastLt = lt;
      });
    this.sql.exec('UPDATE lobby_state SET lobby_lt = ? WHERE id = 1', lastLt.toString());
    if (blockedLt !== null && blockedLt > fromLt) {
      const tries = state.bounce_lt === blockedLt.toString() ? state.bounce_tries + 1 : 1;
      this.sql.exec('UPDATE lobby_state SET bounce_lt = ?, bounce_tries = ? WHERE id = 1', blockedLt.toString(), tries);
    }

    return added;
  }
}
