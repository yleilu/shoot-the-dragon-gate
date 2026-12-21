// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Join, Pass, RoundEnded, RoundStarted, SeatAdded, Timeout } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { describe, expect, test } from 'vitest';
import { effectOfMessage } from '../src/prediction-rules';
import { MAX_REMOVED, predictedCopyOf, predictionFieldOf, removedMessageOf, removedOf, resolveTransactions, withRemoved } from '../src/predictions';
import { addressOf } from './sockets';
import { expectNoDrawValues } from './prediction-fixtures';
import type { Cell } from '@ton/core';
import type { TableRules } from '../src/prediction-rules';
import type { PendingJoin, PredictedEntry, RemovedEntry } from '../src/predictions';
import type { FailedTimeouts } from '../src/timeout-schedule';
import type { SeatCopy, TableCopy } from '../src/table-fold';
import type { TonTransaction } from '../src/ton-api';

const [A, B, C, D, E, MAINTAINER] = [0xa1, 0xb0, 0xc0, 0xd0, 0xe0, 0x4d].map(addressOf) as [
  ReturnType<typeof addressOf>,
  ReturnType<typeof addressOf>,
  ReturnType<typeof addressOf>,
  ReturnType<typeof addressOf>,
  ReturnType<typeof addressOf>,
  ReturnType<typeof addressOf>
];
const [a, b, c, d, e] = [A, B, C, D, E].map((address) => address.toRawString()) as [string, string, string, string, string];
const BLIND = 100n;
const RULES: TableRules = { blind: BLIND, minPlayers: 2 };
const ROUND_ID = 7n;
const EXIT_CODE = 1100;

const seat = (seatKey: number, player: string): SeatCopy => ({ seatKey, player, paid: true, pendingSkip: false, timeoutCount: 0 });

// Seats a (1), b (2), c (3), a on turn, each with 10 blinds. The player d has a balance and no seat.
const copyOf = (overrides: Partial<TableCopy> = {}): TableCopy => ({
  seats: [seat(1, a), seat(2, b), seat(3, c)],
  balances: { [a]: 10n * BLIND, [b]: 10n * BLIND, [c]: 10n * BLIND, [d]: 10n * BLIND },
  pot: 3n * BLIND,
  roundId: ROUND_ID,
  playerOnTurn: a,
  turnDeadlineMs: 1_000,
  gates: { gate1: 3, gate2: 11 },
  lastLt: 5n,
  nextSeatKey: 4,
  ...overrides
});

const entryOf = (overrides: Partial<PredictedEntry> = {}): PredictedEntry => ({
  kind: 'pass',
  hash: 'hash-1',
  roundId: ROUND_ID,
  player: a,
  sentAt: 1_000,
  endsRound: true,
  shown: null,
  ...overrides
});

const bodyOf = (cell: Cell): string => cell.toBoc().toString('base64');
const timeoutBody = (roundId: bigint): string => bodyOf(Timeout.toCell(Timeout.create({ roundId })));
const passBody = bodyOf(Pass.toCell(Pass.create()));
const joinBody = bodyOf(Join.toCell(Join.create()));

const txOf = (overrides: Partial<TonTransaction> = {}): TonTransaction => ({
  hash: 'tx',
  lt: 6n,
  nowMs: 0,
  inMessageHash: null,
  inMessageSource: a,
  inMessageBody: passBody,
  exitCode: null,
  events: [],
  outMessages: [],
  ...overrides
});

const ended = (outcome: bigint, player: typeof A): string =>
  bodyOf(RoundEnded.toCell(RoundEnded.create({ roundId: ROUND_ID, player, outcome, hitCard: null, choice: null, bet: 0n, amount: 0n })));
const started = (roundId: bigint, player: typeof A): string =>
  bodyOf(RoundStarted.toCell(RoundStarted.create({ roundId, player, gate1: 3n, gate2: 11n })));

const TIMEOUT_OUTCOME = 6n;
const PASS_OUTCOME = 5n;

const resolve = (overrides: Partial<Parameters<typeof resolveTransactions>[0]>): ReturnType<typeof resolveTransactions> =>
  resolveTransactions({
    before: copyOf(),
    transactions: [],
    entries: [],
    joins: [],
    failed: undefined,
    maintainer: MAINTAINER,
    rules: RULES,
    ...overrides
  });

const join = (player: string): PendingJoin => ({ hash: `join-${player}`, player });

describe('architecture#10 the predicted copy', () => {
  test('architecture#10 a relayed Join adds a seat at the end, and a Timeout of the player on the last seat then predicts the new seat as next', () => {
    const confirmed = copyOf({ playerOnTurn: c, nextSeatKey: 9 });
    const { copy } = predictedCopyOf(confirmed, [join(d)], [entryOf({ kind: 'timeout', player: c })], RULES);

    expect(copy.seats.at(-1)).toMatchObject({ seatKey: 9, player: d });
    expect(copy.nextSeatKey).toBe(10);
    expect(copy.playerOnTurn).toBe(d);
  });

  test('architecture#10 a predicted Leave of the predicted next player moves the predicted turn to the player after it', () => {
    const { copy, effects } = predictedCopyOf(copyOf(), [], [entryOf({ kind: 'pass', player: a }), entryOf({ kind: 'leave', player: b })], RULES);

    expect(effects.every((effect) => effect !== null)).toBe(true);
    expect(copy.seats.map((s) => s.player)).toEqual([a, c]);
    expect(copy.playerOnTurn).toBe(c);
  });

  test('architecture#10 a pending Join of a seated player adds no seat', () => {
    const { copy } = predictedCopyOf(copyOf(), [join(a)], [], RULES);

    expect(copy.seats).toHaveLength(3);
  });

  test('architecture#10 two pending Joins take the next seat key and the key after it', () => {
    const { copy } = predictedCopyOf(copyOf(), [join(d), join(e)], [], RULES);

    expect(copy.seats.slice(3).map(({ seatKey, player }) => [seatKey, player])).toEqual([[4, d], [5, e]]);
  });

  test('architecture#10 an entry that does not apply gives a null effect and changes nothing', () => {
    const { copy, effects } = predictedCopyOf(copyOf(), [], [entryOf({ kind: 'pass', player: b })], RULES);

    expect(effects).toEqual([null]);
    expect(copy.playerOnTurn).toBe(a);
  });

  test('architecture#4 a prediction field holds no gate cards, no turn deadline and the round id of the confirmed copy', () => {
    const entries = [entryOf()];
    const confirmed = copyOf();
    const field = predictionFieldOf(predictedCopyOf(confirmed, [], entries, RULES), entries);

    expect(field).not.toBeNull();
    expectNoDrawValues(field as NonNullable<typeof field>, confirmed.roundId.toString());
    expect(field?.table.turn).toEqual({ seatKey: 2, player: b, gate1: null, gate2: null, deadline: null });
    expect(field?.messages).toEqual([{ kind: 'pass', hash: 'hash-1', roundId: '7', player: a, sentAt: 1_000, endsRound: true }]);
  });

  test('architecture#4 the prediction field gives endsRound true for a Timeout and a Pass', () => {
    const entries = [entryOf({ kind: 'pass', hash: 'p' }), entryOf({ kind: 'timeout', hash: 't', player: b })];
    const field = predictionFieldOf(predictedCopyOf(copyOf(), [], entries, RULES), entries);

    expect(field?.messages.map(({ kind, endsRound }) => ({ kind, endsRound }))).toEqual([
      { kind: 'pass', endsRound: true },
      { kind: 'timeout', endsRound: true }
    ]);
  });

  test('architecture#4 the prediction field gives endsRound false for a Leave of a player not on turn, and true for a Leave of the player on turn', () => {
    const entries = [entryOf({ kind: 'leave', hash: 'l1', player: c, endsRound: false }), entryOf({ kind: 'leave', hash: 'l2', player: a, endsRound: true })];
    const field = predictionFieldOf(predictedCopyOf(copyOf(), [], entries, RULES), entries);

    expect(field?.messages.map(({ hash, endsRound }) => ({ hash, endsRound }))).toEqual([
      { hash: 'l1', endsRound: false },
      { hash: 'l2', endsRound: true }
    ]);
  });

  test('architecture#4 a prediction field is null for an empty entry list', () => {
    expect(predictionFieldOf(predictedCopyOf(copyOf(), [], [], RULES), [])).toBeNull();
  });
});

describe('architecture#11 the match of transactions', () => {
  test('architecture#11 a matched successful transaction with the shown effect gives confirmed', () => {
    const entry = entryOf({ kind: 'timeout', shown: effectOfMessage(copyOf(), { kind: 'timeout', player: a }, RULES) });
    const transaction = txOf({
      inMessageSource: MAINTAINER.toRawString(),
      inMessageBody: timeoutBody(ROUND_ID),
      events: [ended(TIMEOUT_OUTCOME, A), started(ROUND_ID + 1n, B)]
    });
    const result = resolve({ transactions: [transaction], entries: [entry] });

    expect(result.removed).toEqual([removedOf(entry, 'confirmed', null)]);
    expect(result.removed[0]).toMatchObject({ outcome: 'confirmed', reason: null });
    expect(result.entries).toEqual([]);
  });

  test('architecture#11 a matched transaction with a null shown effect compares with the effect of the message', () => {
    const result = resolve({
      transactions: [txOf({ events: [ended(PASS_OUTCOME, A), started(ROUND_ID + 1n, B)] })],
      entries: [entryOf()]
    });

    expect(result.removed).toMatchObject([{ outcome: 'confirmed', reason: null }]);
  });

  test('architecture#11 a Join before a matched Timeout changes the next player and gives differs', () => {
    const confirmed = copyOf({ playerOnTurn: c });
    const entry = entryOf({ kind: 'timeout', player: c, shown: effectOfMessage(confirmed, { kind: 'timeout', player: c }, RULES) });
    const joinTransaction = txOf({
      lt: 6n,
      inMessageSource: d,
      inMessageBody: joinBody,
      events: [bodyOf(SeatAdded.toCell(SeatAdded.create({ player: D, seatKey: 4n })))]
    });
    const timeoutTransaction = txOf({
      lt: 7n,
      inMessageSource: MAINTAINER.toRawString(),
      inMessageBody: timeoutBody(ROUND_ID),
      events: [ended(TIMEOUT_OUTCOME, C), started(ROUND_ID + 1n, D)]
    });
    const result = resolve({ before: confirmed, transactions: [timeoutTransaction, joinTransaction], entries: [entry], joins: [join(d)] });

    expect(result.removed).toMatchObject([{ outcome: 'rolledBack', reason: 'differs' }]);
    expect(result.joins).toEqual([]);
  });

  test('architecture#11 a matched failed Timeout gives exitCode with the exit code', () => {
    const transaction = txOf({ inMessageSource: MAINTAINER.toRawString(), inMessageBody: timeoutBody(ROUND_ID), exitCode: EXIT_CODE });
    const result = resolve({ transactions: [transaction], entries: [entryOf({ kind: 'timeout' })] });

    expect(result.removed).toMatchObject([{ outcome: 'rolledBack', reason: 'exitCode', exitCode: EXIT_CODE }]);
  });

  test('architecture#11 the failed Timeout that makes the count reach 3 gives timeoutFailing', () => {
    const failed: FailedTimeouts = { roundId: ROUND_ID, count: 2, lastExitCode: EXIT_CODE };
    const transaction = txOf({ inMessageSource: MAINTAINER.toRawString(), inMessageBody: timeoutBody(ROUND_ID), exitCode: EXIT_CODE });
    const result = resolve({ transactions: [transaction], entries: [entryOf({ kind: 'timeout' })], failed });

    expect(result.removed).toMatchObject([{ outcome: 'rolledBack', reason: 'timeoutFailing', exitCode: null }]);
  });

  test('architecture#11 a failed Pass gives exitCode and adds nothing to the Timeout count', () => {
    const failed: FailedTimeouts = { roundId: ROUND_ID, count: 2, lastExitCode: EXIT_CODE };
    const result = resolve({ transactions: [txOf({ exitCode: EXIT_CODE })], entries: [entryOf()], failed });

    expect(result.removed).toMatchObject([{ reason: 'exitCode', exitCode: EXIT_CODE }]);
  });

  test('architecture#11 a round change from an unmatched transaction removes a Timeout and a Pass with roundChanged, and keeps a Leave of a player not on turn', () => {
    const entries = [
      entryOf({ kind: 'timeout', hash: 't' }),
      entryOf({ kind: 'pass', hash: 'p' }),
      entryOf({ kind: 'leave', hash: 'l', player: c, endsRound: false })
    ];
    const transaction = txOf({ inMessageSource: d, events: [ended(PASS_OUTCOME, D), started(ROUND_ID + 1n, B)] });
    const result = resolve({ transactions: [transaction], entries });

    expect(result.removed).toMatchObject([
      { hash: 't', outcome: 'rolledBack', reason: 'roundChanged' },
      { hash: 'p', outcome: 'rolledBack', reason: 'roundChanged' }
    ]);
    expect(result.entries.map(({ hash }) => hash)).toEqual(['l']);
  });

  test('architecture#11 an unmatched transaction that keeps the round id removes no entry', () => {
    const result = resolve({ transactions: [txOf({ inMessageSource: d })], entries: [entryOf()] });

    expect(result.removed).toEqual([]);
    expect(result.entries).toHaveLength(1);
  });

  test('architecture#11 the transaction of the first predicted message changes the round and keeps the later predicted message', () => {
    const entries = [entryOf({ hash: 'first', player: a }), entryOf({ hash: 'second', player: b })];
    const transaction = txOf({ events: [ended(PASS_OUTCOME, A), started(ROUND_ID + 1n, B)] });
    const result = resolve({ transactions: [transaction], entries });

    expect(result.removed).toMatchObject([{ hash: 'first', outcome: 'confirmed' }]);
    expect(result.entries.map(({ hash }) => hash)).toEqual(['second']);
  });

  test('architecture#10 a transaction of a pending Join removes the Join, with or without an exit code', () => {
    const transactions = [
      txOf({ lt: 6n, inMessageSource: d, inMessageBody: joinBody }),
      txOf({ lt: 7n, inMessageSource: e, inMessageBody: joinBody, exitCode: EXIT_CODE })
    ];

    expect(resolve({ transactions, joins: [join(d), join(e)] }).joins).toEqual([]);
    expect(resolve({ transactions: [transactions[0] as TonTransaction], joins: [join(d), join(e)] }).joins).toEqual([join(e)]);
  });

  test('architecture#11 a transaction whose sender has the user-friendly form matches the predicted Pass', () => {
    const transaction = txOf({ inMessageSource: A.toString(), events: [ended(PASS_OUTCOME, A), started(ROUND_ID + 1n, B)] });
    const result = resolve({ transactions: [transaction], entries: [entryOf()] });

    expect(result.removed).toMatchObject([{ outcome: 'confirmed' }]);
  });

  test('architecture#11 with two Pass entries of one player, a transaction of that player matches the first entry only', () => {
    const entries = [entryOf({ hash: 'first' }), entryOf({ hash: 'second' })];
    const result = resolve({ transactions: [txOf({ events: [ended(PASS_OUTCOME, A), started(ROUND_ID + 1n, B)] })], entries });

    expect(result.removed).toMatchObject([{ hash: 'first' }]);
    expect(result.entries.map(({ hash }) => hash)).toEqual(['second']);
  });

  test('architecture#11 a Timeout transaction of the maintainer with a different round id matches no Timeout entry', () => {
    const transaction = txOf({ inMessageSource: MAINTAINER.toRawString(), inMessageBody: timeoutBody(ROUND_ID + 5n) });
    const result = resolve({ transactions: [transaction], entries: [entryOf({ kind: 'timeout' })] });

    expect(result.removed).toEqual([]);
    expect(result.entries).toHaveLength(1);
  });

  test('architecture#11 a Timeout transaction from a player matches no Timeout entry', () => {
    const transaction = txOf({ inMessageSource: a, inMessageBody: timeoutBody(ROUND_ID), exitCode: EXIT_CODE });
    const result = resolve({ transactions: [transaction], entries: [entryOf({ kind: 'timeout' })] });

    expect(result.removed).toEqual([]);
  });

  test('architecture#11 a transaction at or below the last lt of the confirmed copy changes nothing', () => {
    const result = resolve({ transactions: [txOf({ lt: 5n })], entries: [entryOf()] });

    expect(result.removed).toEqual([]);
    expect(result.entries).toHaveLength(1);
  });
});

describe('architecture#11 the removed predictions', () => {
  const removedAt = (index: number): RemovedEntry => removedOf(entryOf({ hash: `h${index}` }), 'confirmed', null);

  test('architecture#11 the removed predictions keep the last 10 in the order of removal', () => {
    const added = Array.from({ length: MAX_REMOVED + 1 }, (_, index) => removedAt(index));
    const list = withRemoved([], added);

    expect(list).toHaveLength(MAX_REMOVED);
    expect(list.map(({ hash }) => hash)).toEqual(added.slice(1).map(({ hash }) => hash));
  });

  test('architecture#11 the API form of a removed prediction holds the round id as text', () => {
    const removed = removedOf(entryOf({ kind: 'timeout' }), 'rolledBack', 'exitCode', EXIT_CODE);

    expect(removedMessageOf(removed)).toEqual({
      kind: 'timeout',
      hash: 'hash-1',
      roundId: '7',
      player: a,
      outcome: 'rolledBack',
      reason: 'exitCode',
      exitCode: EXIT_CODE
    });
  });
});
