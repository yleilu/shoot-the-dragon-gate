import { describe, expect, test } from 'bun:test';
import { isMuted, isOffline } from './channel';

describe('isMuted', () => {
  test('architecture#13 a paused live channel is muted and not offline', () => {
    const paused = { live: true, lastUpdate: 5, paused: true };

    expect(isMuted(paused)).toBe(true);
    expect(isOffline(paused)).toBe(false);
  });

  test('architecture#13 an offline channel is muted', () => {
    expect(isMuted({ live: false, lastUpdate: 5, paused: false })).toBe(true);
  });

  test('architecture#13 a live channel that is not paused is not muted', () => {
    expect(isMuted({ live: true, lastUpdate: 5, paused: false })).toBe(false);
  });

  test('architecture#13 a missing channel is not muted', () => {
    expect(isMuted(null)).toBe(false);
    expect(isMuted(undefined)).toBe(false);
  });
});
