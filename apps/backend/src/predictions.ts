import { Address, Cell } from '@ton/core';
import { Join, Leave, Pass } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { applyEffect, effectOfEvents, effectOfMessage, sameEffect } from './prediction-rules';
import { foldTransactions, tableStateOf, tableTransactionOf, withSeatAdded } from './table-fold';
import { countFailedTimeouts, maintainerTimeoutOf, timeoutsStopped } from './timeout-schedule';
import type { PredictedMessage, PredictionField, RemovedPredictionMessage } from '@stdg/backend-api';
import type { MessageEffect, PredictedKind, TableRules } from './prediction-rules';
import type { TableCopy } from './table-fold';
import type { FailedTimeouts } from './timeout-schedule';
import type { TonTransaction } from './ton-api';

// The prediction lists of a table object (architecture.md, *Predicted messages*): the predicted
// messages and the pending Joins that wait for their transactions, and the match of a real
// transaction to them. A prediction holds no draw value, so the copy that it gives has no gate
// card and no turn deadline.

/** A message that the table object predicts and that waits for its transaction. */
export interface PredictedEntry {
  readonly kind: PredictedKind;
  readonly hash: string;
  readonly roundId: bigint;
  readonly player: string;
  readonly sentAt: number;
  /** True for a message that ends a round (rule **Ends a round**). */
  readonly endsRound: boolean;
  /** The effect that the last state message showed (rule **Predicted values**), or null before the first state message. */
  readonly shown: MessageEffect | null;
}

/** A Join that a relay sent and that waits for its transaction. */
export interface PendingJoin {
  readonly hash: string;
  readonly player: string;
}

/** The reason that a predicted message left the prediction as rolled back. */
export type RollbackReason = 'differs' | 'exitCode' | 'roundChanged' | 'messageExpired' | 'timeoutFailing';

/** A predicted message that left the prediction. */
export interface RemovedEntry {
  readonly kind: PredictedKind;
  readonly hash: string;
  readonly roundId: bigint;
  readonly player: string;
  readonly outcome: 'confirmed' | 'rolledBack';
  readonly reason: RollbackReason | null;
  readonly exitCode: number | null;
}

/** The number of removed predictions that the table object keeps. */
export const MAX_REMOVED = 10;

/** The predicted copy and the effect of each entry that was applied to it. */
export interface PredictedCopy {
  readonly copy: TableCopy;
  /** One effect for each entry, in the order of the entries. It is null for an entry that did not apply. */
  readonly effects: readonly (MessageEffect | null)[];
}

/**
 * Gives the copy after the pending Joins and the predicted messages.
 *
 * @param confirmed - The confirmed copy.
 * @param joins - The pending Joins.
 * @param entries - The predicted messages, in the order of their sends.
 * @param rules - The blind and the minimum players of the table.
 * @returns The predicted copy, with no gate cards and no turn deadline, and the effect of each entry.
 */
export const predictedCopyOf = (
  confirmed: TableCopy,
  joins: readonly PendingJoin[],
  entries: readonly PredictedEntry[],
  rules: TableRules
): PredictedCopy => {
  const seated = joins.reduce(
    (copy, { player }) => (copy.seats.some((seat) => seat.player === player) ? copy : withSeatAdded(copy, copy.nextSeatKey, player)),
    confirmed
  );
  const effects: (MessageEffect | null)[] = [];
  let copy = seated;
  for (const entry of entries) {
    const effect = effectOfMessage(copy, entry, rules);
    effects.push(effect);
    if (effect !== null) {
      copy = applyEffect(copy, effect);
    }
  }

  return { copy: { ...copy, turnDeadlineMs: null, gates: null, roundId: confirmed.roundId }, effects };
};

/**
 * Makes the record of a predicted message that left the prediction.
 *
 * @param entry - The predicted message.
 * @param outcome - Confirmed or rolled back.
 * @param reason - The reason for a rollback, else null.
 * @param exitCode - The exit code for the reason `exitCode`.
 * @returns The removed entry.
 */
export const removedOf = (
  { kind, hash, roundId, player }: PredictedEntry,
  outcome: RemovedEntry['outcome'],
  reason: RollbackReason | null,
  exitCode?: number
): RemovedEntry => ({ kind, hash, roundId, player, outcome, reason, exitCode: exitCode ?? null });

/**
 * Appends removed entries and keeps the last 10.
 *
 * @param list - The removed entries so far.
 * @param added - The entries that were removed after them, in the order of removal.
 * @returns The new list.
 */
export const withRemoved = (list: readonly RemovedEntry[], added: readonly RemovedEntry[]): RemovedEntry[] =>
  [...list, ...added].slice(-MAX_REMOVED);

/** The lists after a fold of transactions: the entries and the Joins that stay, and the entries that left. */
export interface Resolution {
  readonly entries: readonly PredictedEntry[];
  readonly joins: readonly PendingJoin[];
  /** The entries that the fold removed, in the order of removal. */
  readonly removed: readonly RemovedEntry[];
}

const PREFIX_BITS = 32;

const sameAddress = (a: string, b: string): boolean => Address.parse(a).equals(Address.parse(b));

const isFrom = (transaction: TonTransaction, player: string): boolean =>
  transaction.inMessageSource !== null && sameAddress(transaction.inMessageSource, player);

const hasPrefix = ({ inMessageBody }: TonTransaction, prefix: number): boolean => {
  if (inMessageBody === null) {
    return false;
  }
  try {
    const slice = Cell.fromBase64(inMessageBody).beginParse();

    return slice.remainingBits >= PREFIX_BITS && slice.preloadUint(PREFIX_BITS) === prefix;
  } catch {
    return false;
  }
};

const BODY_PREFIX = { pass: Pass.PREFIX, leave: Leave.PREFIX } as const;

// Rule **Match**: a Timeout by the round id of the maintainer, a Pass or a Leave by the player and the body.
const matches = (transaction: TonTransaction, entry: PredictedEntry, maintainer: Address): boolean =>
  entry.kind === 'timeout'
    ? maintainerTimeoutOf(transaction, maintainer) === entry.roundId
    : isFrom(transaction, entry.player) && hasPrefix(transaction, BODY_PREFIX[entry.kind]);

interface FoldState {
  readonly copy: TableCopy;
  readonly entries: readonly PredictedEntry[];
  readonly joins: readonly PendingJoin[];
  readonly removed: readonly RemovedEntry[];
  readonly failed: FailedTimeouts | undefined;
}

interface Verdict {
  readonly removal: RemovedEntry;
  readonly failed: FailedTimeouts | undefined;
}

// The verdict for a matched transaction: rules **Failed Timeout** and **Match**.
const verdictOf = (state: FoldState, entry: PredictedEntry, transaction: TonTransaction, rules: TableRules): Verdict => {
  const { copy, failed } = state;
  if (transaction.exitCode !== null) {
    const counted =
      entry.kind === 'timeout'
        ? countFailedTimeouts(failed, copy.roundId, [{ lt: transaction.lt, roundId: entry.roundId, exitCode: transaction.exitCode }])
        : failed;
    const stopped = entry.kind === 'timeout' && timeoutsStopped(counted, copy.roundId);

    return {
      removal: stopped
        ? removedOf(entry, 'rolledBack', 'timeoutFailing')
        : removedOf(entry, 'rolledBack', 'exitCode', transaction.exitCode),
      failed: counted
    };
  }
  const expected = entry.shown ?? effectOfMessage(copy, entry, rules);
  const same = expected !== null && sameEffect(effectOfEvents(tableTransactionOf(transaction).events), expected);

  return { removal: same ? removedOf(entry, 'confirmed', null) : removedOf(entry, 'rolledBack', 'differs'), failed };
};

const foldOne = (maintainer: Address, rules: TableRules) => (state: FoldState, transaction: TonTransaction): FoldState => {
  const matched = state.entries.find((entry) => matches(transaction, entry, maintainer));
  const copy = foldTransactions(state.copy, [tableTransactionOf(transaction)]);
  const joinIndex = state.joins.findIndex((pending) => isFrom(transaction, pending.player) && hasPrefix(transaction, Join.PREFIX));
  const joins = state.joins.filter((_, index) => index !== joinIndex);

  if (matched !== undefined) {
    const { removal, failed } = verdictOf(state, matched, transaction, rules);

    return {
      copy,
      entries: state.entries.filter((entry) => entry !== matched),
      joins,
      removed: [...state.removed, removal],
      failed
    };
  }
  // Rule **Ends a round**: a round change that no predicted message caused ends each predicted message that ends a round.
  if (copy.roundId === state.copy.roundId) {
    return { ...state, copy, joins };
  }
  const ending = state.entries.filter((entry) => entry.endsRound);

  return {
    ...state,
    copy,
    joins,
    entries: state.entries.filter((entry) => !entry.endsRound),
    removed: [...state.removed, ...ending.map((entry) => removedOf(entry, 'rolledBack', 'roundChanged'))]
  };
};

/**
 * Matches the new transactions of a table to the predicted messages and the pending Joins.
 *
 * @param input - The confirmed copy before the transactions, the transactions, the lists, the stored
 * count of failed Timeouts, the maintainer address and the rules of the table.
 * @returns The entries and the Joins that stay, and the entries that left, in the order of removal.
 */
export const resolveTransactions = (input: {
  readonly before: TableCopy;
  readonly transactions: readonly TonTransaction[];
  readonly entries: readonly PredictedEntry[];
  readonly joins: readonly PendingJoin[];
  readonly failed: FailedTimeouts | undefined;
  readonly maintainer: Address;
  readonly rules: TableRules;
}): Resolution => {
  const { before, entries, joins, failed, maintainer, rules } = input;
  const fresh = input.transactions.filter(({ lt }) => lt > before.lastLt).sort((x, y) => (x.lt < y.lt ? -1 : x.lt > y.lt ? 1 : 0));
  const result = fresh.reduce(foldOne(maintainer, rules), { copy: before, entries, joins, removed: [], failed });

  return { entries: result.entries, joins: result.joins, removed: result.removed };
};

/**
 * Gives the prediction field of a state message.
 *
 * @param predicted - The predicted copy.
 * @param entries - The predicted messages.
 * @returns The field, or null when no message is predicted.
 */
export const predictionFieldOf = (predicted: PredictedCopy, entries: readonly PredictedEntry[]): PredictionField | null => {
  if (entries.length === 0) {
    return null;
  }
  const { copy } = predicted;
  const turnSeat = copy.seats.find((seat) => seat.player === copy.playerOnTurn);
  const messages: PredictedMessage[] = entries.map(({ kind, hash, roundId, player, sentAt, endsRound }) => ({
    kind,
    hash,
    roundId: roundId.toString(),
    player,
    sentAt,
    endsRound
  }));

  return {
    table: {
      ...tableStateOf(copy),
      turn: turnSeat === undefined ? null : { seatKey: turnSeat.seatKey, player: turnSeat.player, gate1: null, gate2: null, deadline: null }
    },
    messages
  };
};

/**
 * Gives the API form of a removed prediction.
 *
 * @param entry - The removed entry.
 * @returns The removed prediction message.
 */
export const removedMessageOf = ({ roundId, ...rest }: RemovedEntry): RemovedPredictionMessage => ({ ...rest, roundId: roundId.toString() });
