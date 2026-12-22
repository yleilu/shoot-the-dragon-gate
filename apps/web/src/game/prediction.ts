import { errorName } from '@stdg/contracts-ts';
import type { HistoryEntry, PredictedKind, PredictedMessageView, ReadyTableView, RollbackView, SeatView, TableView, TurnView } from '../chain/types';

// The prediction rules of the page (demo.md *Predictions*). The console reads the prediction only from
// the state message and computes none of its own.

/** The turn that the page shows: the confirmed turn, or the predicted turn with its estimated deadline. */
export type ShownTurn =
  | { readonly kind: 'confirmed'; readonly turn: TurnView }
  | {
      readonly kind: 'predicted';
      readonly seatKey: number;
      readonly player: string;
      readonly deadline: number;
      /** The last predicted message that ends a round. */
      readonly by: PredictedMessageView;
    };

/** The name of each kind of predicted message, as the page shows it. */
export const KIND_NAMES: Readonly<Record<PredictedKind, string>> = { timeout: 'Timeout', pass: 'Pass', leave: 'Leave' };

/** The seats of the shown copy. */
export const shownSeats = ({ seats, prediction }: TableView): readonly SeatView[] => (prediction === null ? seats : prediction.seats);

/** The player balance of the shown copy, 0 for a player with no entry. */
export const shownBalance = ({ balances, prediction }: TableView, address: string): bigint =>
  (prediction === null ? balances : prediction.balances).get(address) ?? 0n;

/** The pot size of the shown copy. */
export const shownPot = ({ pot, prediction }: TableView): bigint => (prediction === null ? pot : prediction.pot);

/** The players with a skip mark in the shown copy. */
export const shownSkips = (table: TableView): ReadonlySet<string> =>
  table.prediction === null ? table.skipMarks : new Set(table.prediction.seats.filter(({ pendingSkip }) => pendingSkip).map(({ player }) => player));

// The last predicted message that ends a round, as the state message marks it.
const lastEnding = (table: TableView): PredictedMessageView | null =>
  table.prediction === null ? null : (table.prediction.messages.filter(({ endsRound }) => endsRound).at(-1) ?? null);

/**
 * The estimated deadline of a predicted turn: the send time of the last predicted message that ends a
 * round, plus the turn time of the table.
 *
 * @returns The deadline in Unix seconds, or `null` when no predicted message ends a round.
 */
export const estimatedDeadline = (table: ReadyTableView): number | null => {
  const message = lastEnding(table);

  return message === null ? null : message.sentAt + table.config.turnTime;
};

/**
 * The turn of the shown copy. A predicted turn of the player and the seat of the confirmed turn gives the confirmed turn.
 *
 * @returns The shown turn, or `null` when the shown copy has no turn.
 */
export const shownTurn = (table: TableView): ShownTurn | null => {
  const { turn, prediction, config } = table;
  if (prediction === null || config === null) {
    return turn === null ? null : { kind: 'confirmed', turn };
  }
  const predicted = prediction.turn;
  if (predicted === null) {
    return null;
  }
  const by = lastEnding(table);
  if (turn !== null && turn.seatKey === predicted.seatKey && turn.player === predicted.player) {
    return { kind: 'confirmed', turn };
  }

  return by === null ? null : { kind: 'predicted', ...predicted, deadline: by.sentAt + config.turnTime, by };
};

/** The player of the shown turn, or `null` when the shown copy has no turn. */
export const shownTurnPlayer = (table: TableView): string | null => {
  const shown = shownTurn(table);

  return shown === null ? null : shown.kind === 'confirmed' ? shown.turn.player : shown.player;
};

const seatOf = (seats: readonly SeatView[], player: string): SeatView | undefined => seats.find((seat) => seat.player === player);

const sameSeat = (left: SeatView | undefined, right: SeatView | undefined): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.seatKey === right.seatKey &&
    left.paid === right.paid &&
    left.pendingSkip === right.pendingSkip &&
    left.timeoutCount === right.timeoutCount);

/**
 * The players whose seat, player balance, turn or skip mark differs between the shown copy and the confirmed copy.
 *
 * @param table - The table.
 * @param names - The player names by raw address. A balance of an address with no name marks the raw address.
 */
export const pendingPlayers = (table: TableView, names: ReadonlyMap<string, string>): ReadonlySet<string> => {
  const { prediction } = table;
  const pending = new Set<string>();
  if (prediction === null) {
    return pending;
  }
  [...table.seats, ...prediction.seats].forEach(({ player }) => {
    if (!sameSeat(seatOf(table.seats, player), seatOf(prediction.seats, player))) {
      pending.add(player);
    }
  });
  [...table.balances.keys(), ...prediction.balances.keys()].forEach((address) => {
    if ((table.balances.get(address) ?? 0n) !== (prediction.balances.get(address) ?? 0n)) {
      pending.add(names.get(address) ?? address);
    }
  });
  const turnPlayers = [table.turn, prediction.turn].map((turn) => (turn === null ? null : turn.player));
  if (turnPlayers[0] !== turnPlayers[1]) {
    turnPlayers.forEach((player) => player !== null && pending.add(player));
  }
  const shown = shownSkips(table);
  [...table.skipMarks, ...shown].forEach((player) => table.skipMarks.has(player) !== shown.has(player) && pending.add(player));

  return pending;
};

/** True when the pot of the predicted copy differs from the pot of the confirmed copy. */
export const potPending = ({ pot, prediction }: TableView): boolean => prediction !== null && prediction.pot !== pot;

/** True when the seats or the player on turn of the predicted copy differ from the confirmed copy. */
export const ringPending = ({ seats, turn, prediction }: TableView): boolean =>
  prediction !== null &&
  (prediction.seats.length !== seats.length ||
    prediction.seats.some((seat) => !sameSeat(seat, seatOf(seats, seat.player))) ||
    (prediction.turn === null ? turn !== null : turn === null || turn.player !== prediction.turn.player));

/**
 * The hint of the pending mark on the on-turn card (place 1). It names no player, because the on-turn card never shows a
 * message of a different player (demo.md *Predictions*, **Pending mark**, intent 10).
 */
export const CARD_PENDING_HINT = 'The backend predicted this state. The chain did not confirm it yet.';

/** The hint of the pending mark on a row, the pot and the seat ring (places 2 to 4). It is empty when the table holds no prediction. */
export const pendingHint = ({ prediction }: TableView): string =>
  prediction === null
    ? ''
    : `Predicted from ${prediction.messages.map(({ kind, player }) => `${KIND_NAMES[kind]} of ${player}`).join(', ')}. The chain did not confirm it yet.`;

/** The predicted Timeout of a round and a player, or `null`. */
export const predictedTimeoutOf = ({ prediction }: TableView, roundId: bigint, player: string): PredictedMessageView | null =>
  prediction === null ? null : (prediction.messages.find((message) => message.kind === 'timeout' && message.roundId === roundId && message.player === player) ?? null);

export type BlockedAction = 'join' | 'leave' | 'withdraw';

// The predicted message that removed a seat: the newest Leave or Timeout of that player, else the newest message of that
// player. A short-turn removal has no message of its player, so it names the last message that ends a round. That case is
// an approximation: the state message has no cause for each removal.
const removerOf = (table: TableView, player: string): PredictedMessageView | null => {
  if (table.prediction === null) {
    return null;
  }
  const own = table.prediction.messages.filter((message) => message.player === player);

  return own.filter(({ kind }) => kind !== 'pass').at(-1) ?? own.at(-1) ?? lastEnding(table) ?? table.prediction.messages.at(-1) ?? null;
};

const removedSeat = (table: TableView, player: string): boolean =>
  table.prediction !== null && seatOf(table.seats, player) !== undefined && seatOf(table.prediction.seats, player) === undefined;

/**
 * The predicted message that blocks an action of a player (demo.md *Predictions*, **Blocked actions**).
 *
 * @returns The message that made the change, or `null` when nothing blocks the action.
 */
export const blockedBy = (table: TableView, player: string, action: BlockedAction): PredictedMessageView | null => {
  const { prediction, config, seats } = table;
  if (prediction === null) {
    return null;
  }
  if (action === 'leave') {
    const shown = shownTurn(table);

    return shown !== null && shown.kind === 'predicted' && shown.player === player ? shown.by : null;
  }
  if (removedSeat(table, player)) {
    return removerOf(table, player);
  }
  if (action === 'join' && config !== null && seats.length === config.maxSeats && prediction.seats.length < seats.length) {
    const removed = seats.find(({ player: name }) => removedSeat(table, name));

    return removerOf(table, removed === undefined ? player : removed.player);
  }

  return null;
};

/** The reason text of a rollback (demo.md *Predictions*, **Rollback line**). */
export const rollbackText = ({ reason, exitCode }: RollbackView, timeoutFailing: { readonly exitCode: number } | null): string => {
  switch (reason) {
    case 'differs':
      return 'The chain applied it with a different result, for example after a Join that came first.';
    case 'exitCode':
      return `The table refused it with ${exitCode} ${errorName(exitCode ?? 0)}.`;
    case 'roundChanged':
      return 'The round on the chain changed before it arrived.';
    case 'messageExpired':
      return 'It did not reach the chain before it expired: R3 MessageExpired.';
    case 'timeoutFailing':
      return timeoutFailing === null && exitCode === null
        ? 'The Timeouts of this round fail.'
        : `The Timeouts of this round fail with exit code ${timeoutFailing === null ? exitCode : timeoutFailing.exitCode}.`;
  }
};

/**
 * The text of the rollback line.
 *
 * @param names - The player names by raw address.
 */
export const rollbackLineText = (
  rollback: RollbackView,
  names: ReadonlyMap<string, string>,
  timeoutFailing: { readonly exitCode: number } | null,
): string =>
  `⚠ Prediction rolled back: ${KIND_NAMES[rollback.kind]} of ${names.get(rollback.player) ?? rollback.player}. ${rollbackText(rollback, timeoutFailing)}`;

/** One row of the round history: a chain entry, or a rolled-back entry (demo.md *Round area*, rule 5). */
export type HistoryRow =
  | { readonly kind: 'event'; readonly entry: HistoryEntry }
  | { readonly kind: 'rollback'; readonly rollback: RollbackView };

/**
 * The rows of the round history, newest first. A rollback goes above each entry with `seq <= afterSeq`,
 * and below each entry with a larger `seq`. Rollbacks at the same place keep their `order`, newest first.
 */
export const historyRows = (history: readonly HistoryEntry[], rollbacks: readonly RollbackView[]): readonly HistoryRow[] => {
  const placeOf = ({ afterSeq }: RollbackView): number => {
    const index = history.findIndex(({ seq }) => seq <= afterSeq);

    return index === -1 ? history.length : index;
  };
  const before = (place: number): readonly HistoryRow[] =>
    [...rollbacks]
      .filter((rollback) => placeOf(rollback) === place)
      .sort((a, b) => b.order - a.order)
      .map((rollback): HistoryRow => ({ kind: 'rollback', rollback }));

  return [...history.flatMap((entry, place): HistoryRow[] => [...before(place), { kind: 'event', entry }]), ...before(history.length)];
};
