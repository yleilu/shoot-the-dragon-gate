import { describe, expect, test } from 'bun:test';
import type { HistoryEntry, MaintainerStatus, TurnView } from '../chain/types';
import { overlayNextPlayer, overlayState, pendingNotice, waitLabel } from './card-wait';

const DEADLINE = 1000;

const createEntry = (overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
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
    expect(pendingNotice(history, 3n)).toMatchObject({ roundId: 4n });
    expect(pendingNotice(history, 4n)).toMatchObject({ roundId: 5n });
    expect(pendingNotice(history, 5n)).toBeNull();
  });

  test('demo#2 pendingNotice gives a timeout round', () => {
    expect(pendingNotice(history, 2n)).toEqual(createEntry({ roundId: 3n, outcome: 'timeout' }));
  });
});

describe('overlayState', () => {
  test('demo#2 overlayState gives waiting, stuck and timed out', () => {
    const turn = createTurn();
    const timedOut = createEntry({ outcome: 'timeout' });

    expect(overlayState(turn, DEADLINE, createMaintainer(), null)).toBe('waiting');
    expect(overlayState(turn, DEADLINE, createMaintainer({ state: 'too low' }), null)).toBe('stuck');
    expect(overlayState(turn, DEADLINE - 5, createMaintainer(), timedOut)).toBe('timedOut');
    expect(overlayState(turn, DEADLINE - 1, createMaintainer(), null)).toBe('none');
  });

  test('demo#4 an adjacent notice before the deadline gives no overlay', () => {
    expect(overlayState(createTurn(), DEADLINE - 1, createMaintainer(), createEntry())).toBe('none');
  });
});

describe('waitLabel', () => {
  test('demo#4 demo#2 waitLabel names the button of the notice', () => {
    expect(waitLabel(createEntry())).toBe('No move, next round');
    expect(waitLabel(createEntry({ outcome: 'timeout' }))).toBe('Timed out, next round');
    expect(waitLabel(null)).toBeNull();
  });
});

describe('overlayNextPlayer', () => {
  const timeout = createEntry({ roundId: 3n, player: 'Alice', outcome: 'timeout' });

  test('demo#2 overlayNextPlayer names the player of the adjacent-gates round that waits after the Timeout', () => {
    const history = [createEntry({ roundId: 5n, player: 'Carol', outcome: 'win' }), createEntry({ roundId: 4n, player: 'Bob' }), timeout];

    expect(overlayNextPlayer(history, timeout, createTurn({ player: 'Carol' }))).toBe('Bob');
  });

  test('demo#2 overlayNextPlayer names the player of a later Timeout that waits', () => {
    const history = [createEntry({ roundId: 4n, player: 'Bob', outcome: 'timeout' }), timeout];

    expect(overlayNextPlayer(history, timeout, createTurn({ player: 'Carol' }))).toBe('Bob');
  });

  test('demo#2 overlayNextPlayer names the player on turn on the chain when no other notice waits', () => {
    const history = [createEntry({ roundId: 4n, player: 'Bob', outcome: 'win' }), timeout];

    expect(overlayNextPlayer(history, timeout, createTurn({ player: 'Carol' }))).toBe('Carol');
    expect(overlayNextPlayer(history, timeout, null)).toBeNull();
  });
});
