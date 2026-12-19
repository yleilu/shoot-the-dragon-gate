import type { Address } from '@ton/core';
import type { SandboxContract, SendMessageResult } from '@ton/sandbox';
import type { TestGameTable } from '@stdg/contracts-ts';
import { errorName } from '@stdg/contracts-ts';
import type { ActionResult, TableView } from '../types';
import type { LoggedMessage } from './chain';
import { decodeEvents } from './events';
import { firstFailedTransaction, isExcessRefusal } from './start';
import type { SimulatedWorld } from './start';
import { foldEvents, openTableView, readTableView } from './table-view';
import type { PlayerNames, TableIdentity } from './table-view';

interface TableEntry {
  readonly contract: SandboxContract<TestGameTable>;
  view: TableView;
}

/** One message that the chain connection sends to a table or for a table. */
export interface TableSend {
  readonly table: string;
  readonly from: string;
  readonly to: Address;
  readonly op: string;
  readonly cards?: readonly number[];
  readonly send: () => Promise<SendMessageResult>;
}

/** The tables of the simulated chain with their views, and the message log. */
export interface TableRegistry {
  readonly add: (contract: SandboxContract<TestGameTable>, identity: TableIdentity) => Promise<void>;
  readonly view: (table: string) => TableView;
  readonly contract: (table: string) => SandboxContract<TestGameTable>;
  readonly views: () => readonly TableView[];
  /** Sends one message, logs it, folds the events of the table and gives the result of ruling 15. */
  readonly send: (message: TableSend) => Promise<ActionResult>;
  /** Reads the getter parts of each table view. */
  readonly refresh: () => Promise<void>;
  /** Replaces the queue copy of a table (`demo.md` *Queue copy*, step 1). */
  readonly setQueueCopy: (table: string, values: readonly number[]) => void;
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

  return {
    add: async (contract, identity) => {
      entries.set(contract.address.toRawString(), { contract, view: await openTableView(contract, identity, names) });
    },
    view: (table) => entryOf(table).view,
    contract: (table) => entryOf(table).contract,
    views: () => [...entries.values()].map(({ view }) => view),
    send: async ({ table, from, to, op, cards = null, send }) => {
      const entry = entryOf(table);
      const result = await send();
      const failure = firstFailedTransaction(result, (transaction) =>
        isExcessRefusal(transaction, world.minter.address),
      );
      log.push({ from, to: to.toRawString(), op, cards, roundId: null, ok: failure === null });
      entry.view = foldEvents(entry.view, decodeEvents(result.transactions, entry.contract.address), names);

      return failure === null ? { ok: true } : { ok: false, exitCode: failure.exitCode, name: errorName(failure.exitCode) };
    },
    refresh: async () => {
      await Promise.all(
        [...entries.values()].map(async (entry) => {
          entry.view = await readTableView(entry.contract, entry.view, names);
        }),
      );
    },
    setQueueCopy: (table, values) => {
      const entry = entryOf(table);
      entry.view = { ...entry.view, queueCopy: [...values] };
    },
    log: () => [...log],
  };
};
