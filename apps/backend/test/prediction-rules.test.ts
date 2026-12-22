// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import {
  BalanceChanged,
  BalanceChangedReason,
  PotChanged,
  RoundEnded,
  RoundStarted,
  UpkeepState
} from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { describe, expect, test } from 'vitest';
import { applyEffect, effectOfEvents, effectOfMessage, rulesOf, sameEffect } from '../src/prediction-rules';
import { addressOf } from './sockets';
import type { MessageEffect, TableRules } from '../src/prediction-rules';
import type { SeatCopy, TableCopy } from '../src/table-fold';

const A = addressOf(0xa1);
const B = addressOf(0xb0);
const C = addressOf(0xc0);
const [a, b, c, d] = [A, B, C, addressOf(0xd0)].map((address) => address.toRawString()) as [string, string, string, string];
const BLIND = 100n;
const RULES: TableRules = { blind: BLIND, minPlayers: 2 };
const ROUND_ID = 7n;

const seat = (seatKey: number, player: string, overrides: Partial<SeatCopy> = {}): SeatCopy => ({
  seatKey,
  player,
  paid: true,
  pendingSkip: false,
  timeoutCount: 0,
  ...overrides
});

// Seats A (1), B (2), C (3), each with 10 blinds and a paid seat, A on turn, pot 3 blinds.
const copyOf = (overrides: Partial<TableCopy> = {}): TableCopy => ({
  seats: [seat(1, a), seat(2, b), seat(3, c)],
  balances: { [a]: 10n * BLIND, [b]: 10n * BLIND, [c]: 10n * BLIND },
  pot: 3n * BLIND,
  roundId: ROUND_ID,
  playerOnTurn: a,
  turnDeadlineMs: 1_000,
  gates: { gate1: 3, gate2: 11 },
  lastLt: 5n,
  nextSeatKey: 4,
  ...overrides
});

const seatOf = (copy: TableCopy, player: string): SeatCopy | undefined => copy.seats.find((candidate) => candidate.player === player);

describe('architecture#6 the prediction rules of a message', () => {
  test('architecture#6 rulesOf reads the blind and the minimum players of the config', () => {
    expect(rulesOf({ blind: '100', turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 5 })).toEqual(RULES);
  });

  test('architecture#6 the first Timeout ends the round and passes the turn to the next seat', () => {
    const copy = copyOf();
    const effect = effectOfMessage(copy, { kind: 'timeout', player: a }, RULES);

    expect(effect).toEqual({
      steps: [{ step: 'roundEnded', player: a, outcome: 'timeout' }],
      turn: { passed: true, next: b }
    });
    const after = applyEffect(copy, effect as MessageEffect);
    expect(seatOf(after, a)?.timeoutCount).toBe(1);
    expect(after.playerOnTurn).toBe(b);
  });

  test('architecture#6 the second Timeout removes the seat', () => {
    const copy = copyOf({ seats: [seat(1, a, { timeoutCount: 1 }), seat(2, b), seat(3, c)] });
    const effect = effectOfMessage(copy, { kind: 'timeout', player: a }, RULES);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'timeout' },
        { step: 'seatRemoved', player: a, reason: 'timeout' }
      ],
      turn: { passed: true, next: b }
    });
    const after = applyEffect(copy, effect as MessageEffect);
    expect(seatOf(after, a)).toBeUndefined();
    expect(after.playerOnTurn).toBe(b);
  });

  test('architecture#6 a Pass resets the timeout count and passes the turn', () => {
    const copy = copyOf({ seats: [seat(1, a, { timeoutCount: 1 }), seat(2, b), seat(3, c)] });
    const effect = effectOfMessage(copy, { kind: 'pass', player: a }, RULES);

    expect(effect).toEqual({
      steps: [{ step: 'roundEnded', player: a, outcome: 'pass' }],
      turn: { passed: true, next: b }
    });
    expect(seatOf(applyEffect(copy, effect as MessageEffect), a)?.timeoutCount).toBe(0);
  });

  test('architecture#6 a Leave of the player on turn ends the round and removes the seat', () => {
    const effect = effectOfMessage(copyOf(), { kind: 'leave', player: a }, RULES);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'leave' },
        { step: 'seatRemoved', player: a, reason: 'leave' }
      ],
      turn: { passed: true, next: b }
    });
  });

  test('architecture#6 a Leave of a different player removes the seat and keeps the turn', () => {
    const copy = copyOf();
    const effect = effectOfMessage(copy, { kind: 'leave', player: b }, RULES);

    expect(effect).toEqual({ steps: [{ step: 'seatRemoved', player: b, reason: 'leave' }], turn: { passed: false } });
    const after = applyEffect(copy, effect as MessageEffect);
    expect(seatOf(after, b)).toBeUndefined();
    expect(after.playerOnTurn).toBe(a);
    expect(after.turnDeadlineMs).toBeNull();
  });

  test('architecture#6 the turn wraps to the first seat after the last seat', () => {
    const effect = effectOfMessage(copyOf({ playerOnTurn: c }), { kind: 'pass', player: c }, RULES);

    expect(effect?.turn).toEqual({ passed: true, next: a });
  });

  test('architecture#6 a seat with a short balance and no pending skip is skipped', () => {
    const copy = copyOf({ balances: { [a]: 10n * BLIND, [c]: 10n * BLIND } });
    const effect = effectOfMessage(copy, { kind: 'pass', player: a }, RULES);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'pass' },
        { step: 'turnSkipped', player: b }
      ],
      turn: { passed: true, next: c }
    });
    expect(seatOf(applyEffect(copy, effect as MessageEffect), b)?.pendingSkip).toBe(true);
  });

  test('architecture#6 a seat with a short balance and a pending skip is removed', () => {
    const copy = copyOf({
      seats: [seat(1, a), seat(2, b, { pendingSkip: true }), seat(3, c)],
      balances: { [a]: 10n * BLIND, [c]: 10n * BLIND }
    });
    const effect = effectOfMessage(copy, { kind: 'pass', player: a }, RULES);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'pass' },
        { step: 'seatRemoved', player: b, reason: 'shortTurn' }
      ],
      turn: { passed: true, next: c }
    });
    expect(seatOf(applyEffect(copy, effect as MessageEffect), b)).toBeUndefined();
  });

  test('architecture#6 an empty pot check ends the pot and the next seat pays the blind', () => {
    const copy = copyOf({ pot: 0n });
    const effect = effectOfMessage(copy, { kind: 'pass', player: a }, RULES);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'pass' },
        { step: 'potEnded' },
        { step: 'blindCharged', player: b, balance: 9n * BLIND, pot: BLIND }
      ],
      turn: { passed: true, next: b }
    });
    const after = applyEffect(copy, effect as MessageEffect);
    expect(after.pot).toBe(BLIND);
    expect(after.balances[b]).toBe(9n * BLIND);
    expect(after.seats.map(({ paid }) => paid)).toEqual([false, true, false]);
  });

  test('architecture#6 fewer seats than the minimum players leaves no turn and no blind', () => {
    const copy = copyOf({ seats: [seat(1, a, { timeoutCount: 1 }), seat(2, b)], pot: 2n * BLIND });
    const effect = effectOfMessage(copy, { kind: 'timeout', player: a }, RULES);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'timeout' },
        { step: 'seatRemoved', player: a, reason: 'timeout' }
      ],
      turn: { passed: true, next: null }
    });
    expect(applyEffect(copy, effect as MessageEffect).playerOnTurn).toBeNull();
  });

  test('architecture#6 a message that does not apply gives null', () => {
    expect(effectOfMessage(copyOf(), { kind: 'pass', player: b }, RULES)).toBeNull();
    expect(effectOfMessage(copyOf({ playerOnTurn: null }), { kind: 'timeout', player: a }, RULES)).toBeNull();
    expect(effectOfMessage(copyOf({ playerOnTurn: null }), { kind: 'pass', player: a }, RULES)).toBeNull();
    expect(effectOfMessage(copyOf(), { kind: 'leave', player: d }, RULES)).toBeNull();
  });

  test('architecture#9 the copy after an effect holds no draw value', () => {
    const copy = copyOf();
    const messages = [
      { kind: 'timeout', player: a },
      { kind: 'pass', player: a },
      { kind: 'leave', player: a },
      { kind: 'leave', player: b }
    ] as const;

    for (const message of messages) {
      const after = applyEffect(copy, effectOfMessage(copy, message, RULES) as MessageEffect);
      expect(after.turnDeadlineMs).toBeNull();
      expect(after.gates).toBeNull();
      expect(after.roundId).toBe(ROUND_ID);
      expect(after.lastLt).toBe(5n);
    }
  });
});

describe('architecture#6 the effect of the events of a transaction', () => {
  const ended = (outcome: bigint, player = A): RoundEnded =>
    RoundEnded.create({ roundId: ROUND_ID, player, outcome, hitCard: null, choice: null, bet: 0n, amount: 0n });

  test('architecture#6 the events up to the first RoundStarted give the effect', () => {
    const effect = effectOfEvents([
      ended(6n),
      UpkeepState.create({ roundId: ROUND_ID, playerOnTurn: null, turnDeadline: 0n }),
      BalanceChanged.create({ player: B, balance: 9n * BLIND, reason: BalanceChangedReason.Blind }),
      PotChanged.create({ pot: 4n * BLIND }),
      RoundStarted.create({ roundId: ROUND_ID + 1n, player: B, gate1: 3n, gate2: 11n }),
      ended(0n, B),
      RoundStarted.create({ roundId: ROUND_ID + 2n, player: C, gate1: 4n, gate2: 12n })
    ]);

    expect(effect).toEqual({
      steps: [
        { step: 'roundEnded', player: a, outcome: 'timeout' },
        { step: 'blindCharged', player: b, balance: 9n * BLIND, pot: 4n * BLIND }
      ],
      turn: { passed: true, next: b }
    });
  });

  test('architecture#6 the outcomes map to timeout, pass, leave and other', () => {
    const outcomeOf = (outcome: bigint): unknown => effectOfEvents([ended(outcome)]).steps[0];

    expect(outcomeOf(6n)).toEqual({ step: 'roundEnded', player: a, outcome: 'timeout' });
    expect(outcomeOf(5n)).toEqual({ step: 'roundEnded', player: a, outcome: 'pass' });
    expect(outcomeOf(7n)).toEqual({ step: 'roundEnded', player: a, outcome: 'leave' });
    expect(outcomeOf(1n)).toEqual({ step: 'roundEnded', player: a, outcome: 'other' });
  });

  test('architecture#6 a RoundEnded with no RoundStarted gives a null next', () => {
    expect(effectOfEvents([ended(6n)]).turn).toEqual({ passed: true, next: null });
  });

  test('architecture#6 a transaction with no RoundEnded passes no turn', () => {
    expect(effectOfEvents([]).turn).toEqual({ passed: false });
  });

  test('architecture#6 applyEffect throws on an other outcome', () => {
    const effect = effectOfEvents([ended(1n)]);

    expect(() => applyEffect(copyOf(), effect)).toThrow();
  });
});

describe('architecture#6 the comparison of two effects', () => {
  const base = (): MessageEffect => effectOfMessage(copyOf(), { kind: 'pass', player: a }, RULES) as MessageEffect;

  test('architecture#6 equal effects are the same', () => {
    expect(sameEffect(base(), base())).toBe(true);
  });

  test('architecture#6 effects that differ only in next are not the same', () => {
    expect(sameEffect(base(), { ...base(), turn: { passed: true, next: c } })).toBe(false);
  });

  test('architecture#6 effects that differ in a step or a bigint are not the same', () => {
    const charged = (balance: bigint): MessageEffect => ({
      steps: [{ step: 'blindCharged', player: b, balance, pot: BLIND }],
      turn: { passed: false }
    });

    expect(sameEffect(charged(9n), charged(9n))).toBe(true);
    expect(sameEffect(charged(9n), charged(8n))).toBe(false);
    expect(sameEffect(base(), { ...base(), steps: [] })).toBe(false);
  });
});
