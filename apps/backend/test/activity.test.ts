import { describe, expect, test } from 'vitest';
import {
  ACTIVITY_GRACE_MS,
  activityOf,
  activityReportOf,
  activeSocketsOf,
  graceEndAt,
  isActive,
  nextGraceEndOf,
} from '../src/activity';

// A WebSocket with an attachment, as `deserializeAttachment` gives it.
const socketWith = (attachment: unknown): WebSocket => ({ deserializeAttachment: () => attachment }) as unknown as WebSocket;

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

  test('architecture#13 activeSocketsOf keeps active sockets and sockets in grace, and drops idle sockets and sockets with no activity', () => {
    const active = socketWith({ activity: { openedAt: 0, state: 'active' } });
    const inGrace = socketWith({ activity: { openedAt: 0, state: null } });
    const idle = socketWith({ activity: { openedAt: 0, state: 'idle' } });
    const none = socketWith(null);

    expect(activeSocketsOf([active, inGrace, idle, none], ACTIVITY_GRACE_MS - 1)).toEqual([active, inGrace]);
    expect(activeSocketsOf([active, inGrace, idle, none], ACTIVITY_GRACE_MS)).toEqual([active]);
  });

  test('architecture#13 nextGraceEndOf gives the earliest grace end, or null when no socket is in its grace', () => {
    const late = socketWith({ activity: { openedAt: 5_000, state: null } });
    const early = socketWith({ activity: { openedAt: 1_000, state: null } });
    const reported = socketWith({ activity: { openedAt: 0, state: 'active' } });

    expect(nextGraceEndOf([late, early, reported], 2_000)).toBe(1_000 + ACTIVITY_GRACE_MS);
    expect(nextGraceEndOf([late, reported], 5_000 + ACTIVITY_GRACE_MS)).toBeNull();
    expect(nextGraceEndOf([], 0)).toBeNull();
  });
});
