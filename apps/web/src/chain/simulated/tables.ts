import type { Address } from '@ton/core';
import type { BlockchainTransaction, SandboxContract, SendMessageResult } from '@ton/sandbox';
import type { TestGameTable } from '@stdg/contracts-ts';
import { errorName } from '@stdg/contracts-ts';
import type { ActionResult, TableView } from '../types';
import { createBlocks, resultOf } from './blocks';
import type { BlockStep, Blocks, Sent, StopAfter } from './blocks';
import type { LoggedMessage } from './chain';
import { decodeEvents } from './events';
import { firstFailedTransaction } from './start';
import type { SimulatedWorld } from './start';
import { foldEventGroups, openTableView, readTableView } from './table-view';
import type { PlayerNames, TableIdentity } from './table-view';

interface TableEntry {
  readonly contract: SandboxContract<TestGameTable>;
  /** The view with the events of each transaction that ran, also of a send whose result did not come yet. */
  view: TableView;
  /** The view of the snapshot: the view at the end of the last check in which no trace of the table ran. */
  shown: TableView;
}

/** A send on the list of a block. Its trace runs from its first stepped block to its last block. */
interface Waiting {
  readonly message: TableSend | LoggedSend;
  readonly table: string | null;
  /** The transactions of the trace so far. */
  readonly transactions: BlockchainTransaction[];
  stepped: boolean;
  ended: boolean;
}

/** One message that the chain connection sends. */
export interface LoggedSend {
  readonly from: string;
  readonly to: Address;
  readonly op: string;
  readonly cards?: readonly number[];
  readonly roundId?: bigint;
  readonly send: () => Promise<SendMessageResult>;
  /** The stop of an open whose replies stop (misuse case 42): the trace ends after this transaction. */
  readonly stopAfter?: StopAfter;
  /**
   * Runs one time when the trace ends: in its last block, before the check of that block reads the
   * state, so the snapshot of the finality block holds what it changes. With a block interval of 0,
   * it runs before `settled` resolves.
   */
  readonly onEnded?: (logged: LoggedResult) => void;
}

/** One message that the chain connection sends to a table or for a table. */
export interface TableSend extends LoggedSend {
  readonly table: string;
  /**
   * Changes the view at the transaction of the message at the table, in the order of the fold, so
   * that a later draw of the same block or of a later block applies after it. `accepted` is false
   * when that transaction failed.
   */
  readonly atTable?: (view: TableView, accepted: boolean) => TableView;
}

/** The transactions of one logged message and the `ActionResult`. */
export interface LoggedResult {
  readonly result: SendMessageResult;
  readonly outcome: ActionResult;
}

/** The tables of the simulated chain with their views, and the message log. */
export interface TableRegistry {
  readonly add: (contract: SandboxContract<TestGameTable>, identity: TableIdentity) => Promise<void>;
  /** True when the registry holds the table at the raw address `table`. */
  readonly has: (table: string) => boolean;
  /** The view of the table with each history entry, also an entry that waits for the last block of its trace. */
  readonly view: (table: string) => TableView;
  readonly contract: (table: string) => SandboxContract<TestGameTable>;
  /**
   * The view of each table, as `refresh` last kept it. While a trace of a table runs, the view keeps
   * the state from before the trace. The check of the last block of the trace keeps the new state, so
   * the page shows it at the finality block, with the result (`demo.md` *Blocks*).
   */
  readonly views: () => readonly TableView[];
  /** Folds the table events of the transactions of one block, in the order in which they ran. */
  readonly foldBlock: (steps: readonly BlockStep[]) => void;
  /**
   * Puts one message on the list of the next block (`demo.md` *Blocks*). When `settled` resolves, the
   * registry logs the message, and `settled` gives the
   * `ActionResult`. With a block interval of 0, it folds the events of the table of a `TableSend` then.
   */
  readonly enqueue: (message: TableSend | LoggedSend) => Promise<{ readonly settled: Promise<ActionResult> }>;
  /** `enqueue` of a message that no table event follows. `settled` also gives the transactions of the trace. */
  readonly enqueueLogged: (message: LoggedSend) => Promise<{ readonly settled: Promise<LoggedResult> }>;
  /**
   * Reads the getter parts of each table view. Keeps the view for `views` when no trace of the table
   * runs, or when a trace of the table ended in the last block.
   */
  readonly refresh: () => Promise<void>;
  /** Records the refusal of a `SetNextCards` as its message result. The queue copy does not change. */
  readonly recordNextCardsRefusal: (table: string, result: ActionResult) => void;
  readonly log: () => readonly LoggedMessage[];
}

/**
 * Creates the table registry of a simulated world.
 *
 * @param world - The simulated world. Its players give the player names.
 * @param blocks - The blocks of the chain. The default runs each send at once.
 */
export const createTableRegistry = (world: SimulatedWorld, blocks: Blocks = createBlocks(world.blockchain, 0)): TableRegistry => {
  const names: PlayerNames = new Map(world.players.map(({ name, wallet }) => [wallet.address.toRawString(), name]));
  const entries = new Map<string, TableEntry>();
  const log: LoggedMessage[] = [];
  const waiting = new Map<Sent, Waiting>();

  const entryOf = (table: string): TableEntry => {
    const entry = entries.get(table);
    if (entry === undefined) {
      throw new Error(`Unknown table ${table}`);
    }

    return entry;
  };

  // The tables with a trace that ended in the last block that ran.
  let endedInBlock = new Set<string>();

  const loggedOf = (result: SendMessageResult): LoggedResult => {
    const failure = firstFailedTransaction(result);
    const outcome: ActionResult =
      failure === null ? { ok: true } : { ok: false, exitCode: failure.exitCode, name: errorName(failure.exitCode) };

    return { result, outcome };
  };

  const record = ({ from, to, op, cards, roundId }: LoggedSend, result: SendMessageResult, block: number, lastBlock: number): LoggedResult => {
    const logged = loggedOf(result);
    log.push({
      from,
      to: to.toRawString(),
      op,
      cards: cards ?? null,
      roundId: roundId ?? null,
      ok: logged.outcome.ok,
      block,
      lastBlock,
    });

    return logged;
  };

  // The change of `atTable` of a message, when `transactions` hold its transaction at the table.
  const atTableOf = (message: TableSend | LoggedSend, entry: TableEntry, transactions: readonly BlockchainTransaction[], view: TableView): TableView => {
    if (!('atTable' in message) || message.atTable === undefined) {
      return view;
    }
    const atTable = transactions.find(({ inMessage }) => inMessage?.info.type === 'internal' && inMessage.info.dest.equals(entry.contract.address));

    return atTable === undefined ? view : message.atTable(view, firstFailedTransaction(resultOf([atTable])) === null);
  };

  const fold = (entry: TableEntry, message: TableSend | LoggedSend, result: SendMessageResult): void => {
    entry.view = foldEventGroups(entry.view, [decodeEvents(result.transactions, entry.contract.address)], names, (_index, view) =>
      atTableOf(message, entry, result.transactions, view),
    );
  };

  const settledOf = async (message: TableSend | LoggedSend, sent: Sent): Promise<LoggedResult> => {
    const own: Waiting = { message, table: 'table' in message ? message.table : null, transactions: [], stepped: false, ended: false };
    waiting.set(sent, own);
    try {
      const [result, block, lastBlock] = await Promise.all([sent.settled, sent.firstBlock, sent.lastBlock]);
      const logged = record(message, result, block, lastBlock);
      if (own.table !== null && !own.stepped) {
        fold(entryOf(own.table), message, result);
      }
      if (!own.ended) {
        message.onEnded?.(logged);
      }

      return logged;
    } finally {
      waiting.delete(sent);
    }
  };

  // True while a trace of `table` runs: from its first block up to and with its last block.
  const tracing = (table: string): boolean =>
    [...waiting.values()].some((own) => own.table === table && own.stepped && !own.ended);

  const foldBlock = (steps: readonly BlockStep[]): void => {
    endedInBlock = new Set();
    const all = steps.flatMap(({ sent, transactions, last, error }) => {
      const own = waiting.get(sent);
      own?.transactions.push(...transactions);

      return own === undefined ? [] : [{ own, transactions, last, error }];
    });
    const owned = all.flatMap(({ own, transactions, last }) => (own.table === null ? [] : [{ own, table: own.table, transactions, last }]));
    new Set(owned.map(({ table }) => table)).forEach((table) => {
      const entry = entryOf(table);
      const ofTable = owned.filter((step) => step.table === table);
      entry.view = foldEventGroups(
        entry.view,
        ofTable.map(({ transactions }) => decodeEvents(transactions, entry.contract.address)),
        names,
        (index, view) => {
          const step = ofTable[index];

          return step === undefined ? view : atTableOf(step.own.message, entry, step.transactions, view);
        },
      );
      ofTable.forEach(({ own }) => {
        own.stepped = true;
      });
    });
    all.filter(({ last }) => last).forEach(({ own, error }) => {
      own.ended = true;
      if (own.table !== null) {
        endedInBlock.add(own.table);
      }
      // A trace that threw has no result: `settled` rejects, and no `onEnded` reads a result that is not there.
      if (!error) {
        own.message.onEnded?.(loggedOf(resultOf(own.transactions)));
      }
    });
  };

  return {
    add: async (contract, identity) => {
      const view = await openTableView(contract, identity, names);
      entries.set(contract.address.toRawString(), { contract, view, shown: view });
    },
    has: (table) => entries.has(table),
    view: (table) => entryOf(table).view,
    contract: (table) => entryOf(table).contract,
    views: () => [...entries.values()].map(({ shown }) => shown),
    foldBlock,
    enqueue: async (message) => {
      const settled = settledOf(message, await blocks.enqueue(message.send, message.stopAfter));

      return { settled: settled.then(({ outcome }) => outcome) };
    },
    enqueueLogged: async (message) => ({ settled: settledOf(message, await blocks.enqueue(message.send, message.stopAfter)) }),
    refresh: async () => {
      await Promise.all(
        [...entries.entries()].map(async ([address, entry]) => {
          entry.view = await readTableView(entry.contract, entry.view, names);
          if (!tracing(address) || endedInBlock.has(address)) {
            entry.shown = entry.view;
          }
        }),
      );
    },
    recordNextCardsRefusal: (table, result) => {
      const entry = entryOf(table);
      entry.view = { ...entry.view, nextCardsResult: result };
    },
    log: () => [...log],
  };
};
