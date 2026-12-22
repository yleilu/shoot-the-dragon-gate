import type { ActivityReport } from '@stdg/backend-api';

type ActivityState = ActivityReport['state'];

/** Time after the open of a WebSocket in which a socket with no report counts as active. */
export const ACTIVITY_GRACE_MS = 30_000;

/** The activity of one WebSocket. `state` is null while no report came. */
export interface SocketActivity {
  readonly openedAt: number;
  readonly state: ActivityState | null;
}

const isState = (value: unknown): value is ActivityState => value === 'active' || value === 'idle';

export const activityReportOf = (message: string | ArrayBuffer): ActivityState | null => {
  if (typeof message !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(message);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { kind, state } = parsed as { kind?: unknown; state?: unknown };
    return kind === 'activity' && isState(state) ? state : null;
  } catch {
    return null;
  }
};

export const isActive = (activity: SocketActivity, now: number): boolean =>
  activity.state === null ? now - activity.openedAt < ACTIVITY_GRACE_MS : activity.state === 'active';

export const activityOf = (attachment: unknown): SocketActivity | null => {
  if (typeof attachment !== 'object' || attachment === null) return null;
  const value: unknown = (attachment as { activity?: unknown }).activity;
  if (typeof value !== 'object' || value === null) return null;
  const { openedAt, state } = value as { openedAt?: unknown; state?: unknown };
  if (typeof openedAt !== 'number') return null;
  if (state === null) return { openedAt, state: null };
  return isState(state) ? { openedAt, state } : null;
};

/** The time at which the grace ends, or null when a report came or the grace has ended. */
export const graceEndAt = (activity: SocketActivity, now: number): number | null => {
  if (activity.state !== null) return null;
  const end = activity.openedAt + ACTIVITY_GRACE_MS;
  return now < end ? end : null;
};

/**
 * The WebSockets that count for the periodic read (architecture.md, *Idle connections*). A WebSocket
 * with no activity in its attachment counts as idle.
 */
export const activeSocketsOf = (sockets: readonly WebSocket[], now: number): WebSocket[] =>
  sockets.filter((socket) => {
    const activity = activityOf(socket.deserializeAttachment());

    return activity !== null && isActive(activity, now);
  });

/** The earliest grace end of the WebSockets, or null when no WebSocket is in its grace. */
export const nextGraceEndOf = (sockets: readonly WebSocket[], now: number): number | null => {
  const ends = sockets.flatMap((socket) => {
    const activity = activityOf(socket.deserializeAttachment());
    const end = activity === null ? null : graceEndAt(activity, now);

    return end === null ? [] : [end];
  });

  return ends.length === 0 ? null : Math.min(...ends);
};
