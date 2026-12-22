import { BalanceChangedReason, Outcome, SeatRemovedReason } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import {
  withBalance,
  withPot,
  withPotEnded,
  withRoundEnded,
  withSeatRemoved,
  withTurnSkipped,
  withTurnStarted
} from './table-fold';
import type { TableConfigMessage } from '@stdg/backend-api';
import type { TableCopy, TableEvent } from './table-fold';

// The rules of the message that a player or the maintainer sends in a turn (Timeout, Pass, Leave),
// up to the draw of the next round. They follow `contracts/contracts/handlers.tolk` (`handleTimeout`,
// `handlePass`, `handleLeave`) and `contracts/contracts/seats.tolk` (`runPotCheck`, `advanceTurn`).

/** The values of the table config that the rules use. */
export interface TableRules {
  readonly blind: bigint;
  readonly minPlayers: number;
}

/**
 * Reads the rules from the config of a table.
 *
 * @param config - The config message of the table.
 * @returns The blind and the minimum players.
 */
export const rulesOf = (config: TableConfigMessage): TableRules => ({
  blind: BigInt(config.blind),
  minPlayers: config.minPlayers
});

/** The kinds of message that a prediction covers. */
export type PredictedKind = 'timeout' | 'pass' | 'leave';

/** A message of a player: its kind and the raw address of the player that it acts on. */
export interface MessageInput {
  readonly kind: PredictedKind;
  readonly player: string;
}

/** One change of the copy. The steps of an effect are in the order of the events of the contract. */
export type EffectStep =
  | { readonly step: 'roundEnded'; readonly player: string; readonly outcome: 'timeout' | 'pass' | 'leave' | 'other' }
  | { readonly step: 'seatRemoved'; readonly player: string; readonly reason: 'leave' | 'shortTurn' | 'timeout' }
  | { readonly step: 'potEnded' }
  | { readonly step: 'turnSkipped'; readonly player: string }
  | { readonly step: 'blindCharged'; readonly player: string; readonly balance: bigint; readonly pot: bigint };

/** The turn after the message: not passed, or passed to the next player (null when no turn starts). */
export type TurnChange = { readonly passed: false } | { readonly passed: true; readonly next: string | null };

/** The change of one message up to the draw, in the order of the events of the contract. */
export interface MessageEffect {
  readonly steps: readonly EffectStep[];
  readonly turn: TurnChange;
}

const ROUND_OUTCOMES = { timeout: Outcome.Timeout, pass: Outcome.Pass, leave: Outcome.Leave } as const;

const STEP_OUTCOME = new Map<bigint, 'timeout' | 'pass' | 'leave'>([
  [Outcome.Timeout, 'timeout'],
  [Outcome.Pass, 'pass'],
  [Outcome.Leave, 'leave']
]);

const REMOVED_REASONS = new Map<bigint, 'leave' | 'shortTurn' | 'timeout'>([
  [SeatRemovedReason.Leave, 'leave'],
  [SeatRemovedReason.ShortTurn, 'shortTurn'],
  [SeatRemovedReason.Timeout, 'timeout']
]);

const applyStep = (copy: TableCopy, step: EffectStep): TableCopy => {
  switch (step.step) {
    case 'roundEnded': {
      if (step.outcome === 'other') {
        throw new Error('An outcome of another kind has no prediction');
      }

      return {
        ...withRoundEnded(copy, step.player, ROUND_OUTCOMES[step.outcome]),
        playerOnTurn: null,
        turnDeadlineMs: null
      };
    }
    case 'seatRemoved':
      return withSeatRemoved(copy, step.player);
    case 'potEnded':
      return withPotEnded(copy);
    case 'turnSkipped':
      return withTurnSkipped(copy, step.player);
    case 'blindCharged':
      return withPot(withBalance(copy, step.player, step.balance), step.pot);
  }
};

/**
 * The copy after the effect. The copy holds no draw value: the turn deadline and the gates are null.
 * The round id and the last lt do not change.
 *
 * @param copy - The copy before the message.
 * @param effect - The effect of the message.
 * @returns The copy after the effect.
 */
export const applyEffect = (copy: TableCopy, effect: MessageEffect): TableCopy => {
  let next = effect.steps.reduce(applyStep, copy);
  if (effect.turn.passed) {
    next = { ...next, playerOnTurn: effect.turn.next };
    if (effect.turn.next !== null) {
      next = withTurnStarted(next, effect.turn.next);
    }
  }

  return { ...next, turnDeadlineMs: null, gates: null };
};

// The pot check of `seats.tolk` (`potCheckEnds`).
const potEnds = (copy: TableCopy, blind: bigint): boolean => {
  const count = BigInt(copy.seats.length);
  const paid = BigInt(copy.seats.filter((seat) => seat.paid).length);

  return copy.pot + (count - paid) * blind < count * blind;
};

// The turn start loop of `advanceTurn`, steps 1 to 5. Returns the steps and the next player.
const turnStart = (start: TableCopy, cursor: number, rules: TableRules): { steps: EffectStep[]; next: string | null } => {
  const steps: EffectStep[] = [];
  let copy = start;
  let key = cursor;

  for (;;) {
    // Step 1.
    if (copy.seats.length < rules.minPlayers) {
      return { steps, next: null };
    }
    // Step 2: the first seat key above the cursor, else the first seat.
    const seat = copy.seats.find((candidate) => candidate.seatKey > key) ?? copy.seats[0];
    if (seat === undefined) {
      return { steps, next: null };
    }
    key = seat.seatKey;
    const balance = copy.balances[seat.player] ?? 0n;
    // Steps 3 and 4.
    if (balance < rules.blind) {
      const step: EffectStep = seat.pendingSkip
        ? { step: 'seatRemoved', player: seat.player, reason: 'shortTurn' }
        : { step: 'turnSkipped', player: seat.player };
      steps.push(step);
      copy = applyStep(copy, step);
      continue;
    }
    // Step 5.
    if (!seat.paid) {
      steps.push({ step: 'blindCharged', player: seat.player, balance: balance - rules.blind, pot: copy.pot + rules.blind });
    }

    return { steps, next: seat.player };
  }
};

// The steps after a round end: the pot check, then the turn start.
const afterRound = (start: TableCopy, steps: EffectStep[], cursor: number, rules: TableRules): MessageEffect => {
  const all = [...steps];
  let copy = steps.reduce(applyStep, start);
  if (potEnds(copy, rules.blind)) {
    all.push({ step: 'potEnded' });
    copy = applyStep(copy, { step: 'potEnded' });
  }
  const { steps: started, next } = turnStart(copy, cursor, rules);

  return { steps: [...all, ...started], turn: { passed: true, next } };
};

/**
 * The effect of one message up to the draw, in the order of the events of the contract.
 *
 * @param copy - The copy before the message.
 * @param message - The kind of the message and the player that it acts on.
 * @param rules - The blind and the minimum players of the table.
 * @returns The effect, or null when the message does not apply to the copy: a Timeout or a Pass with
 * no player on turn or of a different player, a Leave of a player with no seat.
 */
export const effectOfMessage = (copy: TableCopy, message: MessageInput, rules: TableRules): MessageEffect | null => {
  const { kind, player } = message;
  const onTurn = copy.playerOnTurn !== null && copy.playerOnTurn === player;
  const seat = copy.seats.find((candidate) => candidate.player === player);
  const turnSeat = copy.seats.find((candidate) => candidate.player === copy.playerOnTurn);
  // The cursor is the seat key of the player on turn. A removed seat keeps its key as the cursor.
  const cursor = turnSeat?.seatKey ?? 0;

  if (kind === 'leave') {
    if (seat === undefined) {
      return null;
    }
    if (!onTurn) {
      return { steps: [{ step: 'seatRemoved', player, reason: 'leave' }], turn: { passed: false } };
    }

    return afterRound(
      copy,
      [
        { step: 'roundEnded', player, outcome: 'leave' },
        { step: 'seatRemoved', player, reason: 'leave' }
      ],
      cursor,
      rules
    );
  }
  if (!onTurn || seat === undefined) {
    return null;
  }
  if (kind === 'pass') {
    return afterRound(copy, [{ step: 'roundEnded', player, outcome: 'pass' }], cursor, rules);
  }
  const removed: EffectStep[] = seat.timeoutCount >= 1 ? [{ step: 'seatRemoved', player, reason: 'timeout' }] : [];

  return afterRound(copy, [{ step: 'roundEnded', player, outcome: 'timeout' }, ...removed], cursor, rules);
};

/**
 * The effect of the events of one real transaction, up to and with its first `RoundStarted`. The
 * events after it change nothing.
 *
 * @param events - The events of the transaction, in the order that the table sent them.
 * @returns The effect.
 */
export const effectOfEvents = (events: readonly TableEvent[]): MessageEffect => {
  const steps: EffectStep[] = [];
  let ended = false;
  let next: string | null = null;

  for (const [index, event] of events.entries()) {
    if (event.$ === 'RoundStarted') {
      next = event.player.toRawString();
      break;
    }
    if (event.$ === 'RoundEnded') {
      ended = true;
      steps.push({ step: 'roundEnded', player: event.player.toRawString(), outcome: STEP_OUTCOME.get(event.outcome) ?? 'other' });
    } else if (event.$ === 'SeatRemoved') {
      steps.push({ step: 'seatRemoved', player: event.player.toRawString(), reason: REMOVED_REASONS.get(event.reason) ?? 'leave' });
    } else if (event.$ === 'PotEnded') {
      steps.push({ step: 'potEnded' });
    } else if (event.$ === 'TurnSkipped') {
      steps.push({ step: 'turnSkipped', player: event.player.toRawString() });
    } else if (event.$ === 'BalanceChanged' && event.reason === BalanceChangedReason.Blind) {
      const potEvent = events[index + 1];
      if (potEvent?.$ === 'PotChanged') {
        steps.push({ step: 'blindCharged', player: event.player.toRawString(), balance: event.balance, pot: potEvent.pot });
      }
    }
  }

  return { steps, turn: ended ? { passed: true, next } : { passed: false } };
};

const sameStep = (a: EffectStep, b: EffectStep): boolean => {
  if (a.step !== b.step) {
    return false;
  }
  switch (a.step) {
    case 'potEnded':
      return true;
    case 'blindCharged':
      return b.step === 'blindCharged' && a.player === b.player && a.balance === b.balance && a.pot === b.pot;
    case 'roundEnded':
      return b.step === 'roundEnded' && a.player === b.player && a.outcome === b.outcome;
    case 'seatRemoved':
      return b.step === 'seatRemoved' && a.player === b.player && a.reason === b.reason;
    case 'turnSkipped':
      return b.step === 'turnSkipped' && a.player === b.player;
  }
};

/**
 * Compares two effects field by field.
 *
 * @param a - The first effect.
 * @param b - The second effect.
 * @returns True when the steps and the turn change are equal.
 */
export const sameEffect = (a: MessageEffect, b: MessageEffect): boolean =>
  a.steps.length === b.steps.length &&
  a.steps.every((step, index) => sameStep(step, b.steps[index] as EffectStep)) &&
  a.turn.passed === b.turn.passed &&
  (!a.turn.passed || (b.turn.passed && a.turn.next === b.turn.next));
