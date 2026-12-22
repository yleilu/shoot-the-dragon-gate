import { describe, expect, test } from 'bun:test';
import { channelText, isMuted, isOffline } from './channel';
import { formatClock } from './format';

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

describe('channelText', () => {
  test('demo#12 architecture#13 a paused channel shows the paused text', () => {
    expect(channelText('table', 'table live', { live: true, lastUpdate: null, paused: true })).toBe('table paused (tab idle) · no update yet');
    expect(channelText('backend', 'backend live', { live: true, lastUpdate: 5, paused: true })).toBe(
      `backend paused (tab idle) · last update ${formatClock(5)}`,
    );
  });

  test('demo#12 a live channel that is not paused shows its live text', () => {
    expect(channelText('table', 'table live', { live: true, lastUpdate: 5, paused: false })).toBe('table live');
  });

  test('demo#12 the offline text wins while the channel is closed', () => {
    expect(channelText('table', 'table live', { live: false, lastUpdate: null, paused: true })).toBe('⚠ table offline · no update yet');
    expect(channelText('backend', 'backend live', { live: false, lastUpdate: 5, paused: true })).toBe(`⚠ backend offline · last update ${formatClock(5)}`);
  });
});
