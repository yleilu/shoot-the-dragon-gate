import { describe, expect, test } from 'bun:test';
import type { TurnView } from '../chain/types';
import { countdownText, estimatedCountdown, turnCountdown } from './countdown';

const turn: TurnView = { seatKey: 0, player: 'Bob', gate1: 2, gate2: 8, deadline: 1000 };

describe('turnCountdown', () => {
  test('24 s left', () => {
    const countdown = turnCountdown(turn, 976, false);

    expect(countdown).toEqual({ seconds: 24, expired: false, stale: false, estimated: false });
    expect(countdown !== null && countdownText(countdown)).toBe('24 s left');
  });

  test('0 s at the deadline is expired', () => {
    expect(turnCountdown(turn, 1000, false)).toEqual({ seconds: 0, expired: true, stale: false, estimated: false });
    expect(turnCountdown(turn, 1005, false)).toEqual({ seconds: 0, expired: true, stale: false, estimated: false });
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

describe('estimatedCountdown', () => {
  test('an estimated countdown shows ≈ and never expires', () => {
    const countdown = estimatedCountdown(1030, 1000, false);

    expect(countdown).toEqual({ seconds: 30, expired: false, stale: false, estimated: true });
    expect(countdownText(countdown)).toBe('≈ 30 s left');
  });

  test('an estimated countdown never goes below 0', () => {
    const countdown = estimatedCountdown(1030, 1100, false);

    expect(countdown).toEqual({ seconds: 0, expired: false, stale: false, estimated: true });
    expect(countdownText(countdown)).toBe('≈ 0 s left');
  });

  test('an estimated countdown shows ≈ also while stale', () => {
    expect(countdownText(estimatedCountdown(1030, 1000, true))).toBe('≈ 30 s left');
  });
});
