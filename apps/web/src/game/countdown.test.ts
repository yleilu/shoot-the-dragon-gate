import { describe, expect, test } from 'bun:test';
import type { TurnView } from '../chain/types';
import { countdownText, turnCountdown } from './countdown';

const turn: TurnView = { seatKey: 0, player: 'Bob', gate1: 2, gate2: 8, deadline: 1000 };

describe('turnCountdown', () => {
  test('24 s left', () => {
    const countdown = turnCountdown(turn, 976, false);

    expect(countdown).toEqual({ seconds: 24, expired: false, stale: false });
    expect(countdown !== null && countdownText(countdown)).toBe('24 s left');
  });

  test('0 s at the deadline is expired', () => {
    expect(turnCountdown(turn, 1000, false)).toEqual({ seconds: 0, expired: true, stale: false });
    expect(turnCountdown(turn, 1005, false)).toEqual({ seconds: 0, expired: true, stale: false });
    expect(turnCountdown(turn, 999, false)?.expired).toBe(false);
  });

  test('stale gives ≤', () => {
    const countdown = turnCountdown(turn, 976, true);

    expect(countdown !== null && countdownText(countdown)).toBe('≤ 24 s left');
  });

  test('no turn gives null', () => {
    expect(turnCountdown(null, 976, false)).toBeNull();
  });
});
