import type { Address } from '@ton/core';
import type { SandboxContract, SendMessageResult } from '@ton/sandbox';
import type { TestGameTable } from '@stdg/contracts-ts';
import { errorName } from '@stdg/contracts-ts';
import type { ActionResult, TableView } from '../types';
import type { LoggedMessage } from './chain';
import { decodeEvents } from './events';
import { firstFailedTransaction } from './start';
import type { SimulatedWorld } from './start';
import { foldEvents, openTableView, readTableView } from './table-view';
import type { PlayerNames, TableIdentity } from './table-view';

interface TableEntry {
  readonly contract: SandboxContract<TestGameTable>;
  view: TableView;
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
  readonly view: (table: string) => TableView;
  readonly contract: (table: string) => SandboxContract<TestGameTable>;
  readonly views: () => readonly TableView[];
  /** Sends one message, logs it, folds the events of the table and gives an `ActionResult`. */
  readonly send: (message: TableSend) => Promise<ActionResult>;
  /** Sends one message that no table event follows, logs it and gives an `ActionResult`. */
  readonly sendOther: (message: LoggedSend) => Promise<ActionResult>;
  /** Sends one message and logs it. Gives the transactions and the `ActionResult`. */
  readonly sendLogged: (message: LoggedSend) => Promise<LoggedResult>;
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
 */
export const createTableRegistry = (world: SimulatedWorld): TableRegistry => {
  const names: PlayerNames = new Map(world.players.map(({ name, wallet }) => [wallet.address.toRawString(), name]));
  const entries = new Map<string, TableEntry>();
  const log: LoggedMessage[] = [];

  const entryOf = (table: string): TableEntry => {
    const entry = entries.get(table);
    if (entry === undefined) {
      throw new Error(`Unknown table ${table}`);
    }

    return entry;
  };

  const sendLogged = async ({
    from,
    to,
    op,
    cards,
    roundId,
    send,
  }: LoggedSend): Promise<LoggedResult> => {
    const result = await send();
    const failure = firstFailedTransaction(result);
    log.push({ from, to: to.toRawString(), op, cards: cards ?? null, roundId: roundId ?? null, ok: failure === null });
    const outcome: ActionResult =
      failure === null ? { ok: true } : { ok: false, exitCode: failure.exitCode, name: errorName(failure.exitCode) };

    return { result, outcome };
  };

  return {
    add: async (contract, identity) => {
      entries.set(contract.address.toRawString(), { contract, view: await openTableView(contract, identity, names) });
    },
    has: (table) => entries.has(table),
    view: (table) => entryOf(table).view,
    contract: (table) => entryOf(table).contract,
    views: () => [...entries.values()].map(({ view }) => view),
    send: async ({ table, ...message }) => {
      const entry = entryOf(table);
      const { result, outcome } = await sendLogged(message);
      entry.view = foldEvents(entry.view, decodeEvents(result.transactions, entry.contract.address), names);

      return outcome;
    },
    sendOther: async (message) => (await sendLogged(message)).outcome,
    sendLogged,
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
