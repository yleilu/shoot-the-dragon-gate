import { describe, expect, test } from 'bun:test';
import type { HistoryEntry, PredictedMessageView, PredictionView, ReadyTableView, RollbackView, SeatView, TurnView } from '../chain/types';
import {
  blockedBy,
  estimatedDeadline,
  historyRows,
  pendingHint,
  pendingPlayers,
  potPending,
  predictedTimeoutOf,
  ringPending,
  rollbackLineText,
  rollbackText,
  shownBalance,
  shownPot,
  shownSeats,
  shownSkips,
  shownTurn,
  shownTurnPlayer,
} from './prediction';

const seat = (seatKey: number, player: string, overrides: Partial<SeatView> = {}): SeatView => ({
  seatKey,
  player,
  paid: true,
  pendingSkip: false,
  timeoutCount: 0,
  ...overrides,
});

const message = (kind: PredictedMessageView['kind'], player: string, overrides: Partial<PredictedMessageView> = {}): PredictedMessageView => ({
  kind,
  hash: `${kind}-${player}`,
  roundId: 1n,
  player,
  sentAt: 1000,
  endsRound: kind !== 'leave',
  ...overrides,
});

const aliceTurn: TurnView = { seatKey: 1, player: 'Alice', gate1: 2, gate2: 8, deadline: 990 };

const ALICE = 'raw-alice';
const BOB = 'raw-bob';
const CAROL = 'raw-carol';

// The confirmed copy: Alice on turn, then Bob, then Carol.
const confirmed: ReadyTableView = {
  address: 'table',
  isTestTable: false,
  label: 'Table',
  read: 'ready',
  ready: true,
  config: { blind: 1n, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 3, version: '0.1.0' },
  compatible: true,
  seats: [seat(1, 'Alice'), seat(2, 'Bob'), seat(3, 'Carol')],
  balances: new Map([
    [ALICE, 10n],
    [BOB, 20n],
    [CAROL, 30n],
  ]),
  pot: 5n,
  potNumber: 1,
  lastPotChange: null,
  roundId: 1n,
  turn: aliceTurn,
  prediction: null,
  rollbacks: [],
  history: [],
  skipMarks: new Set(),
  shoeCopy: [],
  cardsLeft: 0,
  queueCopy: [],
  queueFiller: false,
  nextCardsResult: null,
  lastTimeout: null,
  timeoutFailing: null,
  readFailed: false,
  outOfDateVersion: null,
};

const names = new Map([
  [ALICE, 'Alice'],
  [BOB, 'Bob'],
  [CAROL, 'Carol'],
]);

const withPrediction = (prediction: Partial<PredictionView>, table: ReadyTableView = confirmed): ReadyTableView => ({
  ...table,
  prediction: {
    seats: table.seats,
    balances: table.balances,
    pot: table.pot,
    turn: table.turn === null ? null : { seatKey: table.turn.seatKey, player: table.turn.player },
    messages: [],
    ...prediction,
  },
});

// Alice timed out: Bob is on turn.
const afterTimeout = withPrediction({
  turn: { seatKey: 2, player: 'Bob' },
  seats: [seat(1, 'Alice', { timeoutCount: 1 }), seat(2, 'Bob'), seat(3, 'Carol')],
  messages: [message('timeout', 'Alice')],
});

describe('without a prediction', () => {
  test('the shown copy is the confirmed copy', () => {
    expect(shownSeats(confirmed)).toBe(confirmed.seats);
    expect(shownBalance(confirmed, BOB)).toBe(20n);
    expect(shownPot(confirmed)).toBe(5n);
    expect(shownSkips(confirmed)).toBe(confirmed.skipMarks);
    expect(shownTurn(confirmed)).toEqual({ kind: 'confirmed', turn: aliceTurn });
    expect(pendingPlayers(confirmed, names).size).toBe(0);
    expect(potPending(confirmed)).toBe(false);
    expect(ringPending(confirmed)).toBe(false);
    expect(pendingHint(confirmed)).toBe('');
    expect(estimatedDeadline(confirmed)).toBeNull();
  });

  test('a table with no turn shows no turn', () => {
    expect(shownTurn({ ...confirmed, turn: null })).toBeNull();
  });
});

describe('the shown copy of a prediction', () => {
  test('the shown seats, balances, pot and skips come from the predicted copy', () => {
    const table = withPrediction({
      seats: [seat(2, 'Bob', { pendingSkip: true })],
      balances: new Map([[BOB, 19n]]),
      pot: 6n,
    });

    expect(shownSeats(table).map(({ player }) => player)).toEqual(['Bob']);
    expect(shownBalance(table, BOB)).toBe(19n);
    expect(shownBalance(table, ALICE)).toBe(0n);
    expect(shownPot(table)).toBe(6n);
    expect([...shownSkips(table)]).toEqual(['Bob']);
  });

  test('the shown turn of a predicted Timeout is the next player with the estimated deadline', () => {
    const shown = shownTurn(afterTimeout);

    expect(shown).toEqual({ kind: 'predicted', seatKey: 2, player: 'Bob', deadline: 1030, by: message('timeout', 'Alice') });
    expect(estimatedDeadline(afterTimeout)).toBe(1030);
  });

  test('the player of the shown turn is the confirmed or the predicted player, or null', () => {
    expect(shownTurnPlayer(confirmed)).toBe('Alice');
    expect(shownTurnPlayer(afterTimeout)).toBe('Bob');
    expect(shownTurnPlayer({ ...confirmed, turn: null })).toBeNull();
  });

  test('a predicted turn equal to the confirmed turn gives the confirmed turn', () => {
    const table = withPrediction({ messages: [message('leave', 'Carol')] });

    expect(shownTurn(table)).toEqual({ kind: 'confirmed', turn: aliceTurn });
  });

  test('a predicted copy with no turn shows no turn', () => {
    expect(shownTurn(withPrediction({ turn: null, messages: [message('timeout', 'Alice')] }))).toBeNull();
  });

  test('a message with endsRound false is skipped', () => {
    const table = withPrediction({
      turn: { seatKey: 2, player: 'Bob' },
      messages: [message('leave', 'Carol', { sentAt: 900 }), message('timeout', 'Alice', { sentAt: 1000 })],
    });
    const shown = shownTurn(table);

    expect(estimatedDeadline(table)).toBe(1030);
    expect(shown !== null && shown.kind === 'predicted' && shown.by.kind).toBe('timeout');
  });

  test('the last message that ends a round sets the estimated deadline', () => {
    const table = withPrediction({
      turn: { seatKey: 3, player: 'Carol' },
      messages: [message('timeout', 'Alice', { sentAt: 1000 }), message('pass', 'Bob', { sentAt: 1010 })],
    });

    expect(estimatedDeadline(table)).toBe(1040);
  });

  test('no message that ends a round gives no estimated deadline', () => {
    expect(estimatedDeadline(withPrediction({ messages: [message('leave', 'Carol')] }))).toBeNull();
  });
});

describe('the pending mark', () => {
  test('pending players of a second Timeout', () => {
    // Alice timed out twice and lost her seat. Bob is on turn.
    const table = withPrediction({
      seats: [seat(2, 'Bob'), seat(3, 'Carol')],
      turn: { seatKey: 2, player: 'Bob' },
      messages: [message('timeout', 'Alice')],
    });

    expect([...pendingPlayers(table, names)].sort()).toEqual(['Alice', 'Bob']);
  });

  test('pending players: the old player on turn and the new player on turn', () => {
    const table = withPrediction({ turn: { seatKey: 2, player: 'Bob' }, messages: [message('timeout', 'Alice')] });

    expect([...pendingPlayers(table, names)].sort()).toEqual(['Alice', 'Bob']);
  });

  test('a changed balance and a changed skip mark make a player pending', () => {
    const table = withPrediction({
      balances: new Map([
        [ALICE, 10n],
        [BOB, 19n],
        [CAROL, 30n],
      ]),
      seats: [seat(1, 'Alice'), seat(2, 'Bob'), seat(3, 'Carol', { pendingSkip: true })],
    });

    expect([...pendingPlayers(table, names)].sort()).toEqual(['Bob', 'Carol']);
  });

  test('a balance of an unknown player is marked by its raw address', () => {
    const table = withPrediction({ balances: new Map([[ALICE, 10n], [BOB, 20n], [CAROL, 30n], ['raw-dan', 1n]]) });

    expect([...pendingPlayers(table, names)]).toEqual(['raw-dan']);
  });

  test('potPending and ringPending', () => {
    expect(potPending(withPrediction({ pot: 6n }))).toBe(true);
    expect(potPending(afterTimeout)).toBe(false);
    expect(ringPending(afterTimeout)).toBe(true);
    expect(ringPending(withPrediction({ seats: [seat(1, 'Alice'), seat(2, 'Bob')] }))).toBe(true);
    expect(ringPending(withPrediction({ pot: 6n }))).toBe(false);
  });

  test('pendingHint lists each message oldest first', () => {
    const table = withPrediction({ messages: [message('timeout', 'Alice'), message('leave', 'Carol')] });

    expect(pendingHint(table)).toBe('Predicted from Timeout of Alice, Leave of Carol. The chain did not confirm it yet.');
    expect(pendingHint(withPrediction({ messages: [message('pass', 'Bob')] }))).toBe(
      'Predicted from Pass of Bob. The chain did not confirm it yet.',
    );
  });

  test('predictedTimeoutOf finds the Timeout of the round and the player', () => {
    expect(predictedTimeoutOf(afterTimeout, 1n, 'Alice')).toEqual(message('timeout', 'Alice'));
    expect(predictedTimeoutOf(afterTimeout, 2n, 'Alice')).toBeNull();
    expect(predictedTimeoutOf(afterTimeout, 1n, 'Bob')).toBeNull();
    expect(predictedTimeoutOf(withPrediction({ messages: [message('pass', 'Alice')] }), 1n, 'Alice')).toBeNull();
    expect(predictedTimeoutOf(confirmed, 1n, 'Alice')).toBeNull();
  });
});

describe('blockedBy', () => {
  const alicePassed = message('pass', 'Alice');
  const carolLeft = message('leave', 'Carol');

  test('no prediction blocks nothing', () => {
    expect(blockedBy(confirmed, 'Alice', 'join')).toBeNull();
    expect(blockedBy(confirmed, 'Alice', 'leave')).toBeNull();
    expect(blockedBy(confirmed, 'Alice', 'withdraw')).toBeNull();
  });

  test('leave is blocked for the player of a predicted turn, by the message that ends the round', () => {
    expect(blockedBy(afterTimeout, 'Bob', 'leave')).toEqual(message('timeout', 'Alice'));
    expect(blockedBy(afterTimeout, 'Carol', 'leave')).toBeNull();
  });

  test('leave is not blocked while the shown turn is the confirmed turn', () => {
    const table = withPrediction({ messages: [carolLeft], seats: [seat(1, 'Alice'), seat(2, 'Bob')] });

    expect(blockedBy(table, 'Alice', 'leave')).toBeNull();
  });

  test('join and withdraw are blocked when the predicted copy removed the seat of the player', () => {
    const roomy = { ...confirmed, config: { ...confirmed.config, maxSeats: 4 } };
    const table = withPrediction({ seats: [seat(1, 'Alice'), seat(2, 'Bob')], messages: [carolLeft] }, roomy);

    expect(blockedBy(table, 'Carol', 'join')).toEqual(carolLeft);
    expect(blockedBy(table, 'Carol', 'withdraw')).toEqual(carolLeft);
    expect(blockedBy(table, 'Bob', 'join')).toBeNull();
    expect(blockedBy(table, 'Bob', 'withdraw')).toBeNull();
  });

  test('join is blocked by TableFull while the confirmed copy is full and the predicted copy has a free seat', () => {
    const table = withPrediction({ seats: [seat(1, 'Alice'), seat(2, 'Bob')], messages: [carolLeft] });

    expect(blockedBy(table, 'Dan', 'join')).toEqual(carolLeft);
  });

  test('join is not blocked when the confirmed copy has a free seat', () => {
    const open = { ...confirmed, seats: [seat(1, 'Alice'), seat(2, 'Bob')] };
    const table = withPrediction({ seats: [seat(1, 'Alice')], messages: [message('leave', 'Bob')] }, open);

    expect(blockedBy(table, 'Dan', 'join')).toBeNull();
    expect(blockedBy(table, 'Dan', 'withdraw')).toBeNull();
  });

  test('the hint of a seat removal names the Leave, not an older Pass of the same player', () => {
    const pass = message('pass', 'Carol', { hash: 'p' });
    const leave = message('leave', 'Carol', { hash: 'l', endsRound: false });
    const table = withPrediction({ seats: [seat(1, 'Alice'), seat(2, 'Bob')], messages: [pass, leave] });

    expect(blockedBy(table, 'Carol', 'withdraw')).toEqual(leave);
    expect(blockedBy(table, 'Dan', 'join')).toEqual(leave);
  });

  test('a removal with no message of its player names the last message that ends a round', () => {
    const table = withPrediction({ seats: [seat(1, 'Alice'), seat(2, 'Bob')], messages: [alicePassed] });

    expect(blockedBy(table, 'Carol', 'withdraw')).toEqual(alicePassed);
  });
});

describe('rollbackText', () => {
  const rollback = (reason: RollbackView['reason'], exitCode: number | null = null): RollbackView => ({
    hash: 'h',
    kind: 'timeout',
    roundId: 1n,
    player: 'Alice',
    reason,
    exitCode,
    order: 1,
    afterSeq: 0,
    initial: false,
  });

  test('differs', () => {
    expect(rollbackText(rollback('differs'), null)).toBe('The chain applied it with a different result, for example after a Join that came first.');
  });

  test('exitCode', () => {
    expect(rollbackText(rollback('exitCode', 1304), null)).toBe('The table refused it with 1304 WrongRoundId.');
  });

  test('roundChanged', () => {
    expect(rollbackText(rollback('roundChanged'), null)).toBe('The round on the chain changed before it arrived.');
  });

  test('messageExpired', () => {
    expect(rollbackText(rollback('messageExpired'), null)).toBe('It did not reach the chain before it expired: R3 MessageExpired.');
  });

  test('timeoutFailing', () => {
    expect(rollbackText(rollback('timeoutFailing'), { exitCode: 1301 })).toBe('The Timeouts of this round fail with exit code 1301.');
  });

  test('timeoutFailing with no known exit code drops the exit code clause', () => {
    expect(rollbackText(rollback('timeoutFailing'), null)).toBe('The Timeouts of this round fail.');
    expect(rollbackText(rollback('timeoutFailing', 1301), null)).toBe('The Timeouts of this round fail with exit code 1301.');
  });

  test('the rollback line names the kind and the player', () => {
    expect(rollbackLineText(rollback('roundChanged'), new Map([['Alice', 'Alice P']]), null)).toBe(
      '⚠ Prediction rolled back: Timeout of Alice P. The round on the chain changed before it arrived.',
    );
    expect(rollbackLineText({ ...rollback('roundChanged'), kind: 'leave' }, new Map(), null)).toBe(
      '⚠ Prediction rolled back: Leave of Alice. The round on the chain changed before it arrived.',
    );
  });
});

describe('historyRows', () => {
  const entry = (seq: number): HistoryEntry => ({ kind: 'skip', seq, player: 'Alice' });
  const rolledBack = (order: number, afterSeq: number): RollbackView => ({
    hash: `h${order}`,
    kind: 'timeout',
    roundId: 1n,
    player: 'Alice',
    reason: 'roundChanged',
    exitCode: null,
    order,
    afterSeq,
    initial: false,
  });
  const shape = (rows: ReturnType<typeof historyRows>): string[] =>
    rows.map((row) => (row.kind === 'event' ? `e${row.entry.seq}` : `r${row.rollback.order}`));

  test('puts a rollback above the entries that the console had', () => {
    const history = [entry(3), entry(2), entry(1)];

    expect(shape(historyRows(history, [rolledBack(1, 2)]))).toEqual(['e3', 'r1', 'e2', 'e1']);
    expect(shape(historyRows(history, [rolledBack(1, 3)]))).toEqual(['r1', 'e3', 'e2', 'e1']);
    expect(shape(historyRows(history, [rolledBack(1, 0)]))).toEqual(['e3', 'e2', 'e1', 'r1']);
    expect(shape(historyRows(history, []))).toEqual(['e3', 'e2', 'e1']);
  });

  test('two rollbacks with the same afterSeq keep their order, newest first', () => {
    const history = [entry(2), entry(1)];

    expect(shape(historyRows(history, [rolledBack(3, 1), rolledBack(2, 1)]))).toEqual(['e2', 'r3', 'r2', 'e1']);
  });
});
