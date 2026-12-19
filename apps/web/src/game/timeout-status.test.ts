import { describe, expect, test } from 'bun:test';
import type { TurnView } from '../chain/types';
import { lastTimeoutText, timeoutStateText } from './timeout-status';

const NOON = Date.UTC(2026, 11, 19, 12, 0, 0) / 1e3;

const createTurn = (overrides: Partial<TurnView> = {}): TurnView => ({
  seatKey: 0,
  player: '0:01',
  gate1: 2,
  gate2: 8,
  deadline: NOON + 30,
  ...overrides,
});

describe('timeout status', () => {
  test('demo#1 timeoutStateText gives the deadline of a waiting turn, or no turn', () => {
    expect(timeoutStateText(createTurn())).toBe('Timeout due at 12:00:30');
    expect(timeoutStateText(null)).toBe('no turn');
  });

  test('demo#1 lastTimeoutText gives none, or the state with the round id', () => {
    expect(lastTimeoutText(null)).toBe('none');
    expect(lastTimeoutText({ roundId: 7n, state: 'sent' })).toBe('sent · round 7');
    expect(lastTimeoutText({ roundId: 12n, state: 'confirmed' })).toBe('confirmed · round 12');
  });
});
