import type { ActivityReport } from '@stdg/backend-api';
import type { Timer } from '../clock';

type ActivityState = ActivityReport['state'];

/** The page is idle after this time with no input (architecture.md, Idle connections). */
export const IDLE_AFTER_MS = 300_000;

/** The input events that show a user at the page. */
export const INPUT_EVENTS = ['pointermove', 'pointerdown', 'wheel', 'touchstart', 'keydown'] as const;

export interface ActivityMonitor {
  readonly state: () => ActivityState;
  /** Runs `listener` on each change of the state, never on the same state twice. Returns an unsubscribe function. */
  readonly subscribe: (listener: (state: ActivityState) => void) => () => void;
  readonly stop: () => void;
}

export interface ActivityMonitorOptions {
  /** The page document. A test passes a fake. */
  readonly target: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  readonly timer: Timer;
  readonly idleAfterMs?: number;
}

/** Tells whether the page is active: visible, and with an input in the last `idleAfterMs`. A visible page is active at once. */
export const createActivityMonitor = ({ target, timer, idleAfterMs = IDLE_AFTER_MS }: ActivityMonitorOptions): ActivityMonitor => {
  const listeners = new Set<(state: ActivityState) => void>();
  let state: ActivityState = target.visibilityState === 'hidden' ? 'idle' : 'active';
  let stopTimer: () => void = () => {};

  const set = (next: ActivityState): void => {
    if (next === state) return;

    state = next;
    for (const listener of [...listeners]) listener(state);
  };

  const restartTimer = (): void => {
    stopTimer();
    stopTimer = target.visibilityState === 'hidden' ? () => {} : timer.after(idleAfterMs, () => set('idle'));
  };

  const onInput = (): void => {
    if (target.visibilityState === 'hidden') return;

    set('active');
    restartTimer();
  };

  const onVisibility = (): void => {
    set(target.visibilityState === 'hidden' ? 'idle' : 'active');
    restartTimer();
  };

  for (const type of INPUT_EVENTS) target.addEventListener(type, onInput);
  target.addEventListener('visibilitychange', onVisibility);
  restartTimer();

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    stop: () => {
      stopTimer();
      for (const type of INPUT_EVENTS) target.removeEventListener(type, onInput);
      target.removeEventListener('visibilitychange', onVisibility);
      listeners.clear();
    },
  };
};
