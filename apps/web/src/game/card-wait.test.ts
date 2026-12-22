import { describe, expect, test } from 'bun:test';
import type { MaintainerStatus, PredictedMessageView, RemovalEntry, RoundEntry, SkipEntry, TurnView } from '../chain/types';
import { lagLine, lagText, overlayState, pendingNotice, stuckText, timeoutSentence, waitLabel } from './card-wait';

const DEADLINE = 1000;

// No acknowledged predicted round.
const NONE: ReadonlySet<bigint> = new Set();

// A round entry. Its seq is its round id, so that the round order and the seq order agree.
const createEntry = (overrides: Partial<RoundEntry> = {}): RoundEntry => ({
  kind: 'round',
  seq: Number(overrides.roundId ?? 1n),
  roundId: 1n,
  player: 'Bob',
  gate1: 3,
  gate2: 4,
  hitCard: null,
  choice: null,
  bet: 0n,
  outcome: 'adjacent',
  amount: 0n,
  seatRemoved: false,
  ...overrides,
});

const createRemoval = (seq: number, player: string, reason: RemovalEntry['reason'] = 'shortTurn'): RemovalEntry => ({
  kind: 'removal',
  seq,
  player,
  reason,
});

const createSkip = (seq: number, player: string): SkipEntry => ({ kind: 'skip', seq, player });

const createTurn = (overrides: Partial<TurnView> = {}): TurnView => ({
  seatKey: 0,
  player: 'Bob',
  gate1: 2,
  gate2: 8,
  deadline: DEADLINE,
  ...overrides,
});

const createMaintainer = (overrides: Partial<MaintainerStatus> = {}): MaintainerStatus => ({
  address: '0:00',
  ton: 0n,
  timeoutsSent: 0,
  state: 'ok',
  ...overrides,
});

describe('pendingNotice', () => {
  // Newest first, as in `TableView.history`.
  const history = [
    createEntry({ roundId: 6n, outcome: 'win' }),
    createEntry({ roundId: 5n }),
    createEntry({ roundId: 4n }),
    createEntry({ roundId: 3n, outcome: 'timeout' }),
  ];

  test('demo#4 pendingNotice gives each adjacent round in round order', () => {
    expect(pendingNotice(history, 3, NONE)).toMatchObject({ roundId: 4n });
    expect(pendingNotice(history, 4, NONE)).toMatchObject({ roundId: 5n });
    expect(pendingNotice(history, 5, NONE)).toBeNull();
  });

  test('demo#2 pendingNotice gives a timeout round', () => {
    expect(pendingNotice(history, 2, NONE)).toEqual(createEntry({ roundId: 3n, outcome: 'timeout' }));
  });

  test('demo#7 pendingNotice gives a removal at a turn start, and no skip and no removal after a Timeout', () => {
    const withRemovals = [createRemoval(9, 'Carol'), createRemoval(8, 'Bob', 'timeout'), createSkip(7, 'Carol')];

    expect(pendingNotice(withRemovals, 6, NONE)).toEqual(createRemoval(9, 'Carol'));
    expect(pendingNotice(withRemovals, 9, NONE)).toBeNull();
  });

  test('demo#14 an acknowledged predicted round hides its confirmed Timeout screen', () => {
    // The positive case: with no acknowledged round, the confirmed Timeout of round 3 shows.
    expect(pendingNotice(history, 2, NONE)).toMatchObject({ roundId: 3n, outcome: 'timeout' });
    expect(pendingNotice(history, 2, new Set([3n]))).toMatchObject({ roundId: 4n, outcome: 'adjacent' });
    // An acknowledged round hides only a Timeout screen: an adjacent round of that id still shows.
    expect(pendingNotice(history, 3, new Set([4n]))).toMatchObject({ roundId: 4n });
  });
});

describe('overlayState', () => {
  const predicted: PredictedMessageView = { kind: 'timeout', hash: 'h1', roundId: 1n, player: 'Bob', sentAt: DEADLINE - 10, endsRound: true };

  test('demo#14 a predicted Timeout of the turn screen gives timedOut before the deadline', () => {
    // The positive case: with no prediction, the turn screen before the deadline has no overlay.
    expect(overlayState(createTurn(), DEADLINE - 10, createMaintainer(), null, null, null)).toBe('none');
    expect(overlayState(createTurn(), DEADLINE - 10, createMaintainer(), null, null, predicted)).toBe('timedOut');
    expect(overlayState(createTurn(), DEADLINE, createMaintainer({ state: 'too low' }), { exitCode: 1100 }, null, predicted)).toBe('timedOut');
  });

  test('demo#2 overlayState gives waiting, stuck and timed out', () => {
    const turn = createTurn();
    const timedOut = createEntry({ outcome: 'timeout' });

    expect(overlayState(turn, DEADLINE, createMaintainer(), null, null, null)).toBe('waiting');
    expect(overlayState(turn, DEADLINE, createMaintainer({ state: 'too low' }), null, null, null)).toBe('stuck');
    expect(overlayState(turn, DEADLINE - 5, createMaintainer(), null, timedOut, null)).toBe('timedOut');
    expect(overlayState(turn, DEADLINE - 1, createMaintainer(), null, null, null)).toBe('none');
  });

  test('demo#2 Timeout failing gives stuck', () => {
    expect(overlayState(createTurn(), DEADLINE, createMaintainer(), { exitCode: 1100 }, null, null)).toBe('stuck');
    expect(overlayState(createTurn(), DEADLINE - 1, createMaintainer(), { exitCode: 1100 }, null, null)).toBe('none');
  });

  test('demo#4 an adjacent notice before the deadline gives no overlay', () => {
    expect(overlayState(createTurn(), DEADLINE - 1, createMaintainer(), null, createEntry(), null)).toBe('none');
  });

  test('demo#4 an adjacent notice with an expired chain turn gives none', () => {
    expect(overlayState(createTurn(), DEADLINE, createMaintainer(), null, createEntry(), null)).toBe('none');
    expect(overlayState(createTurn(), DEADLINE, createMaintainer({ state: 'too low' }), { exitCode: 1100 }, createEntry(), null)).toBe('none');
  });

  test('demo#7 a removal screen before the deadline gives no overlay', () => {
    expect(overlayState(createTurn(), DEADLINE - 1, createMaintainer(), null, createRemoval(2, 'Carol'), null)).toBe('none');
  });

  test('demo#7 a removal notice with an expired chain turn gives none', () => {
    expect(overlayState(createTurn(), DEADLINE, createMaintainer(), null, createRemoval(2, 'Carol'), null)).toBe('none');
  });
});

describe('stuckText', () => {
  test('demo#2 simulated too low stuck text names the faucet', () => {
    expect(stuckText('simulated', createMaintainer({ state: 'too low' }), null)).toBe(
      'The maintainer TON is too low. Press "Faucet +10 TON" in the status bar.',
    );
  });

  test('demo#2 testnet too low stuck text', () => {
    expect(stuckText('testnet', createMaintainer({ state: 'too low' }), null)).toBe(
      'The maintainer TON is too low, so no Timeout comes. The backend operator must fund the maintainer wallet.',
    );
  });

  test('demo#2 testnet Timeout failing stuck text', () => {
    expect(stuckText('testnet', createMaintainer(), { exitCode: 1100 })).toBe(
      'The Timeouts of this round fail with exit code 1100. Report it as a defect, with the code.',
    );
  });
});

describe('waitLabel', () => {
  test('demo#4 demo#2 demo#7 waitLabel names the button of the notice', () => {
    expect(waitLabel(createEntry())).toBe('No move, next round');
    expect(waitLabel(createEntry({ outcome: 'timeout' }))).toBe('Timed out, next round');
    expect(waitLabel(createRemoval(2, 'Carol'))).toBe('Seat removed, next round');
    expect(waitLabel(null)).toBeNull();
  });
});

describe('demo#1 demo#7 the lag line', () => {
  const history = [
    createEntry({ roundId: 6n, outcome: 'timeout', player: 'Carol' }),
    createEntry({ roundId: 5n, outcome: 'win' }),
    createRemoval(4, 'Dave'),
    createEntry({ roundId: 3n }),
  ];

  test('demo#1 the lag line counts the waiting screens after the shown screen', () => {
    expect(lagLine(history, 2, 7n, NONE)).toEqual({ roundId: 7n, left: 2 });
    expect(lagLine(history, 3, 7n, NONE)).toEqual({ roundId: 7n, left: 1 });
  });

  test('demo#1 no lag line shows when no waiting screen waits after the shown screen', () => {
    expect(lagLine(history, 4, 7n, NONE)).toBeNull();
    expect(lagLine(history, 6, 7n, NONE)).toBeNull();
  });

  test('demo#14 the lag line does not count an acknowledged round', () => {
    // The positive case: the Timeout of round 6 counts with no acknowledged round.
    expect(lagLine(history, 3, 7n, NONE)).toEqual({ roundId: 7n, left: 1 });
    expect(lagLine(history, 3, 7n, new Set([6n]))).toBeNull();
    expect(lagLine(history, 2, 7n, new Set([6n]))).toEqual({ roundId: 7n, left: 1 });
  });

  test('demo#1 the lag text uses "screen" for 1 and "screens" for more', () => {
    expect(lagText({ roundId: 1024n, left: 1 })).toBe('Chain is at round 1024, 1 screen left');
    expect(lagText({ roundId: 7n, left: 2 })).toBe('Chain is at round 7, 2 screens left');
  });
});

describe('timeoutSentence', () => {
  const maintainer = (state: MaintainerStatus['state']): MaintainerStatus => ({ address: '0:aa', ton: 0n, timeoutsSent: 0, state });

  test('simulated too low asks for the faucet', () => {
    expect(timeoutSentence('simulated', maintainer('too low'), null)).toBe(
      'The maintainer TON is too low. Press "Faucet +10 TON" in the status bar.',
    );
  });

  test('testnet too low asks the backend operator', () => {
    expect(timeoutSentence('testnet', maintainer('too low'), null)).toBe(
      'The maintainer TON is too low, so no Timeout comes. The backend operator must fund the maintainer wallet.',
    );
  });

  test('testnet Timeout failing names the exit code', () => {
    expect(timeoutSentence('testnet', maintainer('ok'), { exitCode: 1100 })).toBe(
      'The Timeouts of this round fail with exit code 1100. Report it as a defect, with the code.',
    );
  });

  test('else the maintainer sends it', () => {
    expect(timeoutSentence('testnet', maintainer('ok'), null)).toBe('Wait for the Timeout. The maintainer sends it.');
    expect(timeoutSentence('simulated', maintainer('ok'), null)).toBe('Wait for the Timeout. The maintainer sends it.');
  });
});
