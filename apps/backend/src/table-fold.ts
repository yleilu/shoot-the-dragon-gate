import { Cell } from '@ton/core';
import {
  BalanceChanged,
  Outcome,
  PotChanged,
  PotEnded,
  RoundEnded,
  RoundStarted,
  SeatAdded,
  SeatRemoved,
  TurnSkipped,
  UpkeepState
} from '@stdg/contracts-ts/src/gen/GameTable.gen';
import type { Address, Slice } from '@ton/core';
import type { LedgerView, RoundView, Seat } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import type { TableStateMessage, TurnMessage } from '@stdg/backend-api';

// The copy of the state of one table that the table object keeps (architecture.md, *Table object*).
// The rules of each event come from `gameplay/table-flow.md` (*Turn start*, *Pot life*) and
// `gameplay/round.md` (*In a row*). Each address is in the raw form `0:<hex>`.

/** One seat of the copy, in the seat order. */
export interface SeatCopy {
  readonly seatKey: number;
  readonly player: string;
  readonly paid: boolean;
  readonly pendingSkip: boolean;
  readonly timeoutCount: number;
}

/** The copy of one table. The table object stores it as it is, so each field is structured-clone data. */
export interface TableCopy {
  readonly seats: readonly SeatCopy[];
  /** The balances above 0, by player. */
  readonly balances: Readonly<Record<string, bigint>>;
  readonly pot: bigint;
  readonly roundId: bigint;
  readonly playerOnTurn: string | null;
  /** The pending turn deadline in Unix milliseconds, or null when no turn waits. */
  readonly turnDeadlineMs: number | null;
  /** The gate cards of the current round, or null when no round runs. */
  readonly gates: { readonly gate1: number; readonly gate2: number } | null;
  /** The last applied `lt`. It only increases. */
  readonly lastLt: bigint;
  /** The seat key that the next `SeatAdded` of the table takes, or a lower bound of it. */
  readonly nextSeatKey: number;
}

/** An event of GameTable that changes a value of the copy (`contracts/table.md`, *Events*). */
export type TableEvent =
  | UpkeepState
  | SeatAdded
  | SeatRemoved
  | TurnSkipped
  | RoundStarted
  | RoundEnded
  | BalanceChanged
  | PotChanged
  | PotEnded;

/** A transaction of the table with its events, in the order that the table sent them. */
export interface TableTransaction {
  readonly lt: bigint;
  readonly events: readonly TableEvent[];
}

/** The copy of a table with no seat, no balance and no turn, before any applied transaction. */
export const EMPTY_COPY: TableCopy = {
  seats: [],
  balances: {},
  pot: 0n,
  roundId: 0n,
  playerOnTurn: null,
  turnDeadlineMs: null,
  gates: null,
  lastLt: 0n,
  nextSeatKey: 1
};

/** The getter values of a table that give its copy (`contracts/table.md`, *Getters*). */
export interface TableGetterValues {
  /** `get_seats()`: seat key and seat. */
  readonly seats: Iterable<readonly [bigint, Seat]>;
  /** `get_balances()`: player and balance. */
  readonly balances: Iterable<readonly [Address, bigint]>;
  readonly ledger: LedgerView;
  readonly round: RoundView;
}

/**
 * Gives the copy of a table from its getter values, at its first start (architecture.md, *Table object*).
 *
 * @param values - The results of `get_seats()`, `get_balances()`, `get_ledger()` and `get_round()`.
 * @param lastLt - The lt of the getter state.
 * @returns The copy.
 */
export const tableCopyOf = ({ seats, balances, ledger, round }: TableGetterValues, lastLt: bigint): TableCopy => {
  const { turn } = round;
  const seatKeys = [...seats].map(([seatKey]) => Number(seatKey));

  return {
    seats: [...seats]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([seatKey, seat]) => ({
        seatKey: Number(seatKey),
        player: seat.player.toRawString(),
        paid: seat.paid,
        pendingSkip: seat.pendingSkip,
        timeoutCount: Number(seat.timeoutCount)
      })),
    balances: Object.fromEntries([...balances].map(([player, balance]) => [player.toRawString(), balance])),
    pot: ledger.pot,
    roundId: round.roundId,
    playerOnTurn: turn === null ? null : turn.player.toRawString(),
    turnDeadlineMs: turn === null ? null : Number(turn.deadline) * 1000,
    gates: turn === null ? null : { gate1: Number(turn.gate1), gate2: Number(turn.gate2) },
    lastLt,
    nextSeatKey: Math.max(0, ...seatKeys, Number(round.cursor)) + 1
  };
};

const DECODERS: readonly { readonly prefix: number; readonly decode: (slice: Slice) => TableEvent }[] = [
  UpkeepState,
  SeatAdded,
  SeatRemoved,
  TurnSkipped,
  RoundStarted,
  RoundEnded,
  BalanceChanged,
  PotChanged,
  PotEnded
].map(({ PREFIX, fromSlice }) => ({ prefix: PREFIX, decode: fromSlice }));

const PREFIX_BITS = 32;

const eventOf = (boc: string): TableEvent | null => {
  const slice = Cell.fromBase64(boc).beginParse();
  if (slice.remainingBits < PREFIX_BITS) {
    return null;
  }

  const prefix = slice.preloadUint(PREFIX_BITS);
  const decoder = DECODERS.find((candidate) => candidate.prefix === prefix);

  return decoder === undefined ? null : decoder.decode(slice);
};

/**
 * True for the body of an event that changes a value of the copy: an event that the fold applies.
 *
 * @param boc - The body of the event as a base64 BOC.
 */
export const isCopyEvent = (boc: string): boolean => eventOf(boc) !== null;

/**
 * Reads the events of a transaction of the table. An event that changes no value of the copy, for
 * example `TableWalletSet`, is not in the result.
 *
 * @param transaction - The lt of the transaction and the body of each event as a base64 BOC, in the order of the sends.
 * @returns The lt and the events of the copy.
 */
export const tableTransactionOf = ({ lt, events }: { readonly lt: bigint; readonly events: readonly string[] }): TableTransaction => ({
  lt,
  events: events.map(eventOf).filter((event) => event !== null)
});

const mapSeat = (copy: TableCopy, player: string, change: (seat: SeatCopy) => SeatCopy): TableCopy => ({
  ...copy,
  seats: copy.seats.map((seat) => (seat.player === player ? change(seat) : seat))
});

// The outcomes of a valid Shoot or Pass of the player. They set the timeout count to 0.
const PLAYER_OUTCOMES: readonly bigint[] = [Outcome.Win, Outcome.Lose, Outcome.Post, Outcome.SameRank, Outcome.Pass];

const timeoutCountAfter = (outcome: bigint, count: number): number => {
  if (outcome === Outcome.Timeout) {
    return count + 1;
  }

  return PLAYER_OUTCOMES.includes(outcome) ? 0 : count;
};

/**
 * Sets the round id, the player on turn and the turn deadline of the copy from the upkeep event or
 * the upkeep getter (`contracts/table.md`, *Upkeep interface*).
 *
 * @param copy - The copy.
 * @param upkeep - The upkeep values. A turn deadline of 0 means that no turn waits.
 * @returns The copy with the upkeep values.
 */
export const withUpkeep = (copy: TableCopy, upkeep: UpkeepState): TableCopy => ({
  ...copy,
  roundId: upkeep.roundId,
  playerOnTurn: upkeep.playerOnTurn === null ? null : upkeep.playerOnTurn.toRawString(),
  turnDeadlineMs: upkeep.turnDeadline === 0n ? null : Number(upkeep.turnDeadline) * 1000
});

/**
 * The copy after a `RoundEnded` event: the timeout count of the player and no gate cards.
 *
 * @param copy - The copy.
 * @param player - The raw address of the player of the round.
 * @param outcome - The outcome of the round.
 * @returns The new copy.
 */
export const withRoundEnded = (copy: TableCopy, player: string, outcome: bigint): TableCopy => ({
  ...mapSeat(copy, player, (seat) => ({ ...seat, timeoutCount: timeoutCountAfter(outcome, seat.timeoutCount) })),
  gates: null
});

/**
 * The copy after a `SeatRemoved` event.
 *
 * @param copy - The copy.
 * @param player - The raw address of the player.
 * @returns The new copy.
 */
export const withSeatRemoved = (copy: TableCopy, player: string): TableCopy => ({
  ...copy,
  seats: copy.seats.filter((seat) => seat.player !== player)
});

/**
 * The copy after a `PotEnded` event: no seat is paid.
 *
 * @param copy - The copy.
 * @returns The new copy.
 */
export const withPotEnded = (copy: TableCopy): TableCopy => ({
  ...copy,
  seats: copy.seats.map((seat) => ({ ...seat, paid: false }))
});

/**
 * The copy after a `TurnSkipped` event: the seat has a pending skip.
 *
 * @param copy - The copy.
 * @param player - The raw address of the player.
 * @returns The new copy.
 */
export const withTurnSkipped = (copy: TableCopy, player: string): TableCopy =>
  mapSeat(copy, player, (seat) => ({ ...seat, pendingSkip: true }));

/**
 * The copy after a balance change. A balance of 0 removes the entry, as the balance map of the table does.
 *
 * @param copy - The copy.
 * @param player - The raw address of the player.
 * @param balance - The new balance.
 * @returns The new copy.
 */
export const withBalance = (copy: TableCopy, player: string, balance: bigint): TableCopy => {
  const { [player]: _, ...others } = copy.balances;

  return { ...copy, balances: balance === 0n ? others : { ...others, [player]: balance } };
};

/**
 * The copy after a turn start: the pot blind of the player is paid and a pending skip is removed.
 *
 * @param copy - The copy.
 * @param player - The raw address of the player on turn.
 * @returns The new copy.
 */
export const withTurnStarted = (copy: TableCopy, player: string): TableCopy =>
  mapSeat(copy, player, (seat) => ({ ...seat, paid: true, pendingSkip: false }));

/**
 * The copy after a pot change: a `PotChanged` event or a blind charge.
 *
 * @param copy - The copy.
 * @param pot - The new pot.
 * @returns The new copy.
 */
export const withPot = (copy: TableCopy, pot: bigint): TableCopy => ({ ...copy, pot });

/**
 * The copy after a `SeatAdded` event or a pending Join: an unpaid seat with no pending skip and a
 * timeout count of 0. The next seat key is the seat key plus 1.
 *
 * @param copy - The copy.
 * @param seatKey - The key of the new seat.
 * @param player - The raw address of the player.
 * @returns The new copy.
 */
export const withSeatAdded = (copy: TableCopy, seatKey: number, player: string): TableCopy => ({
  ...copy,
  seats: [...copy.seats, { seatKey, player, paid: false, pendingSkip: false, timeoutCount: 0 }],
  nextSeatKey: seatKey + 1
});

/**
 * Reads a stored copy. A copy of an older backend has no next seat key, so it gets the lower bound
 * of its seats.
 *
 * @param stored - The stored copy.
 * @returns The copy.
 */
export const storedCopyOf = (stored: Omit<TableCopy, 'nextSeatKey'> & { readonly nextSeatKey?: number }): TableCopy => ({
  ...stored,
  nextSeatKey: stored.nextSeatKey ?? Math.max(0, ...stored.seats.map(({ seatKey }) => seatKey)) + 1
});

const applyEvent = (copy: TableCopy, event: TableEvent): TableCopy => {
  switch (event.$) {
    case 'UpkeepState':
      return withUpkeep(copy, event);
    case 'SeatAdded':
      return withSeatAdded(copy, Number(event.seatKey), event.player.toRawString());
    case 'SeatRemoved':
      return withSeatRemoved(copy, event.player.toRawString());
    case 'TurnSkipped':
      return withTurnSkipped(copy, event.player.toRawString());
    case 'RoundStarted':
      // The turn start charged the pot blind and removed a pending skip.
      return {
        ...withTurnStarted(copy, event.player.toRawString()),
        roundId: event.roundId,
        gates: { gate1: Number(event.gate1), gate2: Number(event.gate2) }
      };
    case 'RoundEnded':
      return withRoundEnded(copy, event.player.toRawString(), event.outcome);
    case 'BalanceChanged':
      return withBalance(copy, event.player.toRawString(), event.balance);
    case 'PotChanged':
      return withPot(copy, event.pot);
    case 'PotEnded':
      return withPotEnded(copy);
  }
};

/**
 * Folds the events of the transactions into the copy, in `lt` order. A transaction with an `lt` at
 * or below the last applied `lt` changes nothing, so a transaction that comes two times applies one
 * time only.
 *
 * @param copy - The copy before the transactions.
 * @param transactions - The transactions in any order.
 * @returns The copy after the transactions.
 */
export const foldTransactions = (copy: TableCopy, transactions: readonly TableTransaction[]): TableCopy =>
  [...transactions]
    .sort((a, b) => (a.lt < b.lt ? -1 : a.lt > b.lt ? 1 : 0))
    .reduce(
      (folded, { lt, events }) =>
        lt <= folded.lastLt ? folded : { ...events.reduce(applyEvent, folded), lastLt: lt },
      copy
    );

const turnOf = ({ seats, playerOnTurn, turnDeadlineMs, gates }: TableCopy): TurnMessage | null => {
  const seat = seats.find(({ player }) => player === playerOnTurn);
  if (seat === undefined || turnDeadlineMs === null || gates === null) {
    return null;
  }

  return { seatKey: seat.seatKey, player: seat.player, ...gates, deadline: turnDeadlineMs };
};

/**
 * Gives the table state of a state message (architecture.md, *State message*).
 *
 * @param copy - The copy of the table.
 * @returns The seats, the balances, the pot, the round id and the turn.
 */
export const tableStateOf = (copy: TableCopy): TableStateMessage => ({
  seats: copy.seats,
  balances: Object.entries(copy.balances).map(([player, balance]) => ({ player, balance: balance.toString() })),
  pot: copy.pot.toString(),
  roundId: copy.roundId.toString(),
  turn: turnOf(copy)
});
