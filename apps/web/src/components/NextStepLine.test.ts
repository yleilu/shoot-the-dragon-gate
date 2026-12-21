import { describe, expect, test } from 'bun:test';
import type { ReadyTableView, SeatView, TurnView } from '@/chain/types';
import { UNIT } from '@/game/format';
import { nextStepText } from './NextStepLine';

const DEADLINE = 1000;

const createSeat = (overrides: Partial<SeatView> = {}): SeatView => ({
  seatKey: 0,
  player: 'Bob',
  paid: true,
  pendingSkip: false,
  timeoutCount: 0,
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

const createTable = (overrides: Partial<ReadyTableView> = {}): ReadyTableView => ({
  address: '0:00',
  isTestTable: true,
  label: 'Test table',
  ready: true,
  config: { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6, version: '0.1.0' },
  compatible: true,
  seats: [createSeat(), createSeat({ seatKey: 1, player: 'Alice', paid: false })],
  balances: new Map(),
  pot: UNIT,
  potNumber: 1,
  lastPotChange: UNIT,
  roundId: 1n,
  turn: createTurn(),
  history: [],
  skipMarks: new Set(),
  shoeCopy: [],
  cardsLeft: 50,
  queueCopy: [],
  queueFiller: false,
  nextCardsResult: null,
  lastTimeout: null,
  timeoutFailing: null,
  refusals: new Map(),
  readFailed: false,
  outOfDateVersion: null,
  ...overrides,
});

describe('nextStepText', () => {
  test('demo#6 a too low maintainer on an expired turn asks for the maintainer faucet', () => {
    expect(nextStepText(createTable(), DEADLINE, 'too low', null)).toContain('Faucet +10 TON');
  });

  test('demo#1 an expired turn waits for the Timeout', () => {
    expect(nextStepText(createTable(), DEADLINE, 'ok', null)).toContain('Wait for the Timeout');
  });

  test('demo#1 too few seated players asks for more players', () => {
    const table = createTable({ seats: [createSeat()], turn: null });

    expect(nextStepText(table, DEADLINE - 1, 'ok', null)).toContain('Join more players');
  });

  test('demo#4 a card that waits for a click names its button', () => {
    expect(nextStepText(createTable(), DEADLINE - 1, 'ok', 'No move, next round')).toBe(
      'Click "No move, next round" on the on-turn card',
    );
  });

  test('demo#2 an expired turn comes before the click of the card', () => {
    expect(nextStepText(createTable(), DEADLINE, 'ok', 'Timed out, next round')).toContain('Wait for the Timeout');
  });

  test('demo#1 a waiting turn asks the player on turn to Shoot or Pass', () => {
    expect(nextStepText(createTable(), DEADLINE - 1, 'too low', null)).toBe('Shoot or Pass for Bob.');
  });
});
