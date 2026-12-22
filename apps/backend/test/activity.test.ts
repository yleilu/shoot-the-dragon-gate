import { describe, expect, test } from 'vitest';
import {
  ACTIVITY_GRACE_MS,
  activityOf,
  activityReportOf,
  graceEndAt,
  isActive,
} from '../src/activity';

describe('activity of a WebSocket', () => {
  test('architecture#13 activityReportOf reads an activity report', () => {
    expect(activityReportOf('{"kind":"activity","state":"idle"}')).toBe('idle');
    expect(activityReportOf('{"kind":"activity","state":"active"}')).toBe('active');
  });

  test('architecture#13 activityReportOf gives null for each other message', () => {
    expect(activityReportOf('{"kind":"wallets","addresses":[]}')).toBeNull();
    expect(activityReportOf('{"kind":"activity","state":"away"}')).toBeNull();
    expect(activityReportOf('not json')).toBeNull();
    expect(activityReportOf(new ArrayBuffer(4))).toBeNull();
  });

  test('architecture#13 a socket with no report is active only inside the grace', () => {
    expect(isActive({ openedAt: 0, state: null }, ACTIVITY_GRACE_MS - 1)).toBe(true);
    expect(isActive({ openedAt: 0, state: null }, ACTIVITY_GRACE_MS)).toBe(false);
  });

  test('architecture#13 a report overrides the grace', () => {
    expect(isActive({ openedAt: 0, state: 'idle' }, 1)).toBe(false);
    expect(isActive({ openedAt: 0, state: 'active' }, 10_000_000)).toBe(true);
  });

  test('architecture#13 activityOf reads the activity field of an attachment', () => {
    const activity = { openedAt: 5, state: 'idle' };
    expect(activityOf({ wallets: [], activity })).toEqual(activity);
    expect(activityOf({ activity: { openedAt: 5, state: null } })).toEqual({ openedAt: 5, state: null });
  });

  test('architecture#13 activityOf gives null for a missing or malformed field', () => {
    expect(activityOf(null)).toBeNull();
    expect(activityOf({ wallets: [] })).toBeNull();
    expect(activityOf({ activity: { openedAt: 'x' } })).toBeNull();
    expect(activityOf({ activity: { openedAt: 5, state: 'away' } })).toBeNull();
  });

  test('architecture#13 graceEndAt is the end of the grace while no report came', () => {
    expect(graceEndAt({ openedAt: 100, state: null }, 100)).toBe(100 + ACTIVITY_GRACE_MS);
  });

  test('architecture#13 graceEndAt is null once a report came', () => {
    expect(graceEndAt({ openedAt: 100, state: 'idle' }, 100)).toBeNull();
    expect(graceEndAt({ openedAt: 100, state: 'active' }, 100)).toBeNull();
  });

  test('architecture#13 graceEndAt is null when the grace has ended', () => {
    expect(graceEndAt({ openedAt: 0, state: null }, ACTIVITY_GRACE_MS - 1)).toBe(ACTIVITY_GRACE_MS);
    expect(graceEndAt({ openedAt: 0, state: null }, ACTIVITY_GRACE_MS)).toBeNull();
    expect(graceEndAt({ openedAt: 0, state: null }, ACTIVITY_GRACE_MS + 5)).toBeNull();
  });
});
