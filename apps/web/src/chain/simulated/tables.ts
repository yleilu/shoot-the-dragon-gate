import type { Address } from '@ton/core';
import type { SandboxContract, SendMessageResult } from '@ton/sandbox';
import type { TestGameTable } from '@stdg/contracts-ts';
import { errorName } from '@stdg/contracts-ts';
import type { ActionResult, TableView } from '../types';
import { createBlocks } from './blocks';
import type { BlockStep, Blocks, Sent } from './blocks';
import type { LoggedMessage } from './chain';
import { decodeEvents } from './events';
import { firstFailedTransaction } from './start';
import type { SimulatedWorld } from './start';
import { foldEachGroup, foldEvents, openTableView, readTableView } from './table-view';
import type { PlayerNames, TableIdentity } from './table-view';

interface TableEntry {
  readonly contract: SandboxContract<TestGameTable>;
  /** The view with the events of each transaction that ran, also of a send whose result did not come yet. */
  view: TableView;
}

/** A send on the list of a block, with the `seq` of each history entry that waits for the last block of its trace. */
interface Waiting {
  readonly table: string | null;
  readonly held: Set<number>;
  stepped: boolean;
}

/** One message that the chain connection sends. */
export interface LoggedSend {
  readonly from: string;
  readonly to: Address;
  readonly op: string;
  readonly cards?: readonly number[];
  readonly roundId?: bigint;
  readonly send: () => Promise<SendMessageResult>;
}

/** One message that the chain connection sends to a table or for a table. */
export interface TableSend extends LoggedSend {
  readonly table: string;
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
  /** The view of each table. A history entry shows from the block of the last transaction of its send (`demo.md` *Blocks*). */
  readonly views: () => readonly TableView[];
  /**
   * Folds the table events of the transactions of one block, in the order in which they ran. Each
   * new history entry waits until the block of the last transaction of its send. Then the snapshot
   * that the block reads at its end holds it, and the page shows it at the finality block.
   */
  readonly foldBlock: (steps: readonly BlockStep[]) => void;
  /**
   * Puts one message on the list of the next block (`demo.md` *Blocks*). When `settled` resolves, the
   * registry logs the message, shows the history entries of its trace, and `settled` gives the
   * `ActionResult`. With a block interval of 0, it folds the events of the table of a `TableSend` then.
   */
  readonly enqueue: (message: TableSend | LoggedSend) => Promise<{ readonly settled: Promise<ActionResult> }>;
  // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the maintainer, the next cards and the open send at once, also with blocks
  /** Sends one message at once, logs it, folds the events of the table and gives an `ActionResult`. */
  readonly send: (message: TableSend) => Promise<ActionResult>;
  /** Sends one message at once that no table event follows, logs it and gives an `ActionResult`. */
  readonly sendOther: (message: LoggedSend) => Promise<ActionResult>;
  /** Sends one message at once and logs it. Gives the transactions and the `ActionResult`. */
  readonly sendLogged: (message: LoggedSend) => Promise<LoggedResult>;
  // WIP end: docs/specs/demo.md Blocks
  /** Reads the getter parts of each table view. */
  readonly refresh: () => Promise<void>;
  /**
   * Records the result of a `SetNextCards`. When the table accepts it, the queue copy becomes
   * `values`, and `filler` marks its first card (`demo.md` *Queue copy*, step 1).
   */
  readonly recordNextCards: (table: string, values: readonly number[], filler: boolean, result: ActionResult) => void;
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

  const record = ({ from, to, op, cards, roundId }: LoggedSend, result: SendMessageResult, block: number, lastBlock: number): LoggedResult => {
    const failure = firstFailedTransaction(result);
    log.push({
      from,
      to: to.toRawString(),
      op,
      cards: cards ?? null,
      roundId: roundId ?? null,
      ok: failure === null,
      block,
      lastBlock,
    });
    const outcome: ActionResult =
      failure === null ? { ok: true } : { ok: false, exitCode: failure.exitCode, name: errorName(failure.exitCode) };

    return { result, outcome };
  };

  const fold = (entry: TableEntry, result: SendMessageResult): void => {
    entry.view = foldEvents(entry.view, decodeEvents(result.transactions, entry.contract.address), names);
  };

  // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the maintainer, the next cards and the open send at once, also with blocks
  const sendLogged = async (message: LoggedSend): Promise<LoggedResult> =>
    record(message, await message.send(), blocks.current(), blocks.current());
  // WIP end: docs/specs/demo.md Blocks

  const settledOf = async (message: TableSend | LoggedSend, sent: Sent): Promise<ActionResult> => {
    const own: Waiting = { table: 'table' in message ? message.table : null, held: new Set(), stepped: false };
    waiting.set(sent, own);
    try {
      const [result, block, lastBlock] = await Promise.all([sent.settled, sent.firstBlock, sent.lastBlock]);
      const { outcome } = record(message, result, block, lastBlock);
      if (own.table !== null && !own.stepped) {
        fold(entryOf(own.table), result);
      }

      return outcome;
    } finally {
      waiting.delete(sent);
    }
  };

  // The `seq` of each history entry of `table` that waits for the last block of its trace.
  const heldOf = (table: string): ReadonlySet<number> =>
    new Set([...waiting.values()].filter((own) => own.table === table).flatMap(({ held }) => [...held]));

  const shown = (address: string, view: TableView): TableView => {
    const held = heldOf(address);

    return held.size === 0 ? view : { ...view, history: view.history.filter(({ seq }) => !held.has(seq)) };
  };

  const foldBlock = (steps: readonly BlockStep[]): void => {
    const owned = steps.flatMap(({ sent, transactions, last }) => {
      const own = waiting.get(sent);

      return own === undefined || own.table === null ? [] : [{ own, table: own.table, transactions, last }];
    });
    new Set(owned.map(({ table }) => table)).forEach((table) => {
      const entry = entryOf(table);
      const ofTable = owned.filter((step) => step.table === table);
      const folded = foldEachGroup(
        entry.view,
        ofTable.map(({ transactions }) => decodeEvents(transactions, entry.contract.address)),
        names,
      );
      folded.forEach((view, index) => {
        const before = index === 0 ? entry.view : folded[index - 1];
        const seen = new Set((before?.history ?? []).map(({ seq }) => seq));
        view.history.filter(({ seq }) => !seen.has(seq)).forEach(({ seq }) => ofTable[index]?.own.held.add(seq));
      });
      entry.view = folded.at(-1) ?? entry.view;
      ofTable.forEach(({ own }) => {
        own.stepped = true;
      });
    });
    // The snapshot that this block reads at its end holds the history of each trace that ends in this block.
    owned.filter(({ last }) => last).forEach(({ own }) => own.held.clear());
  };

  return {
    add: async (contract, identity) => {
      entries.set(contract.address.toRawString(), { contract, view: await openTableView(contract, identity, names) });
    },
    has: (table) => entries.has(table),
    view: (table) => entryOf(table).view,
    contract: (table) => entryOf(table).contract,
    views: () => [...entries.entries()].map(([address, { view }]) => shown(address, view)),
    foldBlock,
    enqueue: async (message) => ({ settled: settledOf(message, await blocks.enqueue(message.send)) }),
    // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the maintainer, the next cards and the open send at once, also with blocks
    send: async ({ table, ...message }) => {
      const entry = entryOf(table);
      const { result, outcome } = await sendLogged(message);
      fold(entry, result);

      return outcome;
    },
    sendOther: async (message) => (await sendLogged(message)).outcome,
    sendLogged,
    // WIP end: docs/specs/demo.md Blocks
    refresh: async () => {
      await Promise.all(
        [...entries.values()].map(async (entry) => {
          entry.view = await readTableView(entry.contract, entry.view, names);
        }),
      );
    },
    recordNextCards: (table, values, filler, result) => {
      const entry = entryOf(table);
      entry.view = result.ok
        ? { ...entry.view, queueCopy: [...values], queueFiller: filler && values.length > 0, nextCardsResult: result }
        : { ...entry.view, nextCardsResult: result };
    },
    log: () => [...log],
  };
};
