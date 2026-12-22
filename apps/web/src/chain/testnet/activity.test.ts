import { describe, expect, test } from 'bun:test';
import type { ActivityReport } from '@stdg/backend-api';
import { IDLE_AFTER_MS, INPUT_EVENTS, createActivityMonitor, type ActivityMonitorOptions } from './activity';
import { createFakeTime } from './test-support';

type State = ActivityReport['state'];

const createFakeTarget = (visibilityState: 'visible' | 'hidden') => {
  const listeners = new Map<string, Set<() => void>>();
  const target = {
    visibilityState,
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set<() => void>();

      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener);
    },
  };
  const fire = (type: string): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener();
  };
  const listenerCount = (): number => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);

  return { target, fire, listenerCount };
};

const setup = (visibilityState: 'visible' | 'hidden' = 'visible', idleAfterMs?: number) => {
  const time = createFakeTime();
  const fake = createFakeTarget(visibilityState);
  const monitor = createActivityMonitor({ target: fake.target as unknown as ActivityMonitorOptions['target'], timer: time, idleAfterMs });
  const calls: State[] = [];

  monitor.subscribe((state) => calls.push(state));

  return { time, monitor, calls, ...fake };
};

describe('activity monitor', () => {
  test('architecture#13 a visible page starts active', () => {
    expect(setup('visible').monitor.state()).toBe('active');
    expect(setup('hidden').monitor.state()).toBe('idle');
  });

  test('architecture#13 a hidden page gives one idle call', () => {
    const { target, fire, calls } = setup('visible');

    target.visibilityState = 'hidden';
    fire('visibilitychange');
    fire('visibilitychange');

    expect(calls).toEqual(['idle']);
  });

  test('architecture#13 a visible page gives one active call with no input', () => {
    const { target, fire, calls, monitor } = setup('hidden');

    target.visibilityState = 'visible';
    fire('visibilitychange');

    expect(calls).toEqual(['active']);
    expect(monitor.state()).toBe('active');
  });

  test('architecture#13 5 minutes with no input gives idle, and a keydown gives active', () => {
    const { time, fire, calls } = setup('visible');

    time.advance(IDLE_AFTER_MS - 1);
    expect(calls).toEqual([]);
    time.advance(1);
    expect(calls).toEqual(['idle']);
    fire('keydown');
    expect(calls).toEqual(['idle', 'active']);
  });

  test('architecture#13 idleAfterMs sets the idle time', () => {
    const { time, calls } = setup('visible', 1_000);

    time.advance(999);
    expect(calls).toEqual([]);
    time.advance(1);
    expect(calls).toEqual(['idle']);
  });

  test('architecture#13 an input restarts the idle timer', () => {
    const { time, fire, calls } = setup('visible', 1_000);

    time.advance(900);
    fire('pointerdown');
    time.advance(900);
    expect(calls).toEqual([]);
    time.advance(100);
    expect(calls).toEqual(['idle']);
  });

  test('architecture#13 a return to visible restarts the idle timer', () => {
    const { time, target, fire, calls } = setup('visible', 1_000);

    target.visibilityState = 'hidden';
    fire('visibilitychange');
    time.advance(5_000);
    target.visibilityState = 'visible';
    fire('visibilitychange');
    time.advance(999);
    expect(calls).toEqual(['idle', 'active']);
    time.advance(1);
    expect(calls).toEqual(['idle', 'active', 'idle']);
  });

  test('architecture#13 an input on a hidden page does not make it active', () => {
    const { target, fire, calls, monitor } = setup('visible');

    target.visibilityState = 'hidden';
    fire('visibilitychange');
    fire('pointermove');

    expect(calls).toEqual(['idle']);
    expect(monitor.state()).toBe('idle');
  });

  test('architecture#13 ten pointermove events while active give no call', () => {
    const { fire, calls } = setup('visible');

    for (let i = 0; i < 10; i += 1) fire('pointermove');

    expect(calls).toEqual([]);
  });

  test('architecture#13 each input event type makes an idle page active', () => {
    for (const type of INPUT_EVENTS) {
      const { time, fire, calls } = setup('visible', 1_000);

      time.advance(1_000);
      fire(type);
      expect(calls).toEqual(['idle', 'active']);
    }
  });

  test('architecture#13 stop removes each listener and the timer', () => {
    const { time, monitor, fire, listenerCount, calls } = setup('visible', 1_000);

    expect(listenerCount()).toBe(INPUT_EVENTS.length + 1);
    expect(time.pending()).toBe(1);
    monitor.stop();
    expect(listenerCount()).toBe(0);
    expect(time.pending()).toBe(0);
    time.advance(5_000);
    fire('keydown');
    expect(calls).toEqual([]);
  });

  test('architecture#13 unsubscribe stops the calls to a listener', () => {
    const { time, monitor } = setup('visible', 1_000);
    const seen: State[] = [];
    const unsubscribe = monitor.subscribe((state) => seen.push(state));

    unsubscribe();
    time.advance(1_000);

    expect(seen).toEqual([]);
  });
});
