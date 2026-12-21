import type { ActionResult, ChainSnapshot, HistoryEntry } from '../types';
import type { LoggedMessage, SimulatedChain } from './chain';

/** A history entry as plain data: each `bigint` as its decimal text. */
export type HandleEntry = Readonly<Record<string, string | number | boolean | null>>;

/**
 * The state of one table as plain data, for a browser test to read. Each amount is the decimal text
 * of its `bigint`. The balances are by player name.
 */
export interface HandleTable {
  readonly roundId: string;
  readonly pot: string;
  readonly potNumber: number;
  readonly seats: readonly string[];
  readonly turn: { readonly player: string; readonly gate1: number; readonly gate2: number; readonly deadline: number } | null;
  readonly balances: Readonly<Record<string, string>>;
  readonly history: readonly HandleEntry[];
  readonly skipMarks: readonly string[];
  readonly queueCopy: readonly number[];
  readonly queueFiller: boolean;
}

/**
 * The test handle of the browser tests (demo.md *Terms*, *Test handle*). A test reads the state
 * through it. It has no access to the maintainer wallet.
 */
export interface SimulatedTestHandle {
  /** The message log. Each message holds the block of its first and of its last transaction. */
  readonly messageLog: () => readonly LoggedMessage[];
  /** The number of the current block (demo.md *Blocks*). */
  readonly blockNumber: () => number;
  readonly chainTime: () => ChainSnapshot['chainTime'];
  /** Reads the state of the table `table`, or `null` when the chain has no such table. It writes nothing. */
  readonly table: (table: string) => HandleTable | null;
  /** The TON balance of the player wallet `player` in nanoTON as a decimal text, or `null` for an unknown name. */
  readonly walletTon: (player: string) => string | null;
  readonly setNextCards: (table: string, values: readonly number[]) => Promise<ActionResult>;
  /**
   * The next open delivers the transactions up to and with the deploy transaction of the table, and
   * drops each later message, so that the lobby gets no reply (demo.md *Misuse cases*, case 42). One time only.
   */
  readonly stopOpenReplies: () => void;
}

declare global {
  interface Window {
    __stdgSim: SimulatedTestHandle;
  }
}

const plainValue = (value: unknown): string | number | boolean | null => {
  if (typeof value === 'bigint') {
    return value.toString();
  }

  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null;
};

const plainEntry = (entry: HistoryEntry): HandleEntry =>
  Object.fromEntries(Object.entries(entry).map(([key, value]: [string, unknown]) => [key, plainValue(value)]));

const readTable = (chain: SimulatedChain, address: string): HandleTable | null => {
  const { tables, players } = chain.snapshot();
  const view = tables.find((table) => table.address === address);
  if (view === undefined) {
    return null;
  }
  const nameOf = new Map(players.map(({ name, address: player }) => [player, name]));

  return {
    roundId: view.roundId.toString(),
    pot: view.pot.toString(),
    potNumber: view.potNumber,
    seats: view.seats.map(({ player }) => player),
    turn: view.turn === null ? null : { player: view.turn.player, gate1: view.turn.gate1, gate2: view.turn.gate2, deadline: view.turn.deadline },
    balances: Object.fromEntries([...view.balances].map(([player, amount]) => [nameOf.get(player) ?? player, amount.toString()])),
    history: view.history.map(plainEntry),
    skipMarks: [...view.skipMarks],
    queueCopy: [...view.queueCopy],
    queueFiller: view.queueFiller,
  };
};

/** Sets `window.__stdgSim`, so that a browser test reads the message log, the chain time and the table state. */
export const installTestHandle = (chain: SimulatedChain): void => {
  window.__stdgSim = {
    messageLog: () => chain.messageLog(),
    blockNumber: () => chain.blockNumber(),
    chainTime: () => chain.snapshot().chainTime,
    table: (table) => readTable(chain, table),
    walletTon: (player) => chain.snapshot().players.find(({ name }) => name === player)?.ton?.toString() ?? null,
    setNextCards: (table, values) => chain.testControls.setNextCards(table, values),
    stopOpenReplies: () => chain.stopOpenReplies(),
  };
};
