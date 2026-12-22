import { describe, expect, test } from 'bun:test';
import type { Clock } from '../clock';
import { createSerialRunner } from '../serial';
import type { ChainSnapshot } from '../types';
import { createSimulatedChain } from './chain';
import { createFakeClock, createFakeTimer, startTestChain } from './support';

const secondsOf = (ms: number): number => Math.floor(ms / 1e3);

/** Resolves with the next snapshot that the chain publishes. */
const nextSnapshot = (subscribe: (listener: (snapshot: ChainSnapshot) => void) => () => void): Promise<ChainSnapshot> =>
  new Promise((resolve) => {
    const stop = subscribe((snapshot) => {
      stop();
      resolve(snapshot);
    });
  });

/** Moves the clock by one second, fires the timer and waits for the snapshot of that tick. */
const tickOnce = async ({ chain, clock, timer }: Awaited<ReturnType<typeof startTestChain>>): Promise<ChainSnapshot> => {
  const published = nextSnapshot(chain.subscribe);
  clock.advance(1e3);
  timer.fire();

  return published;
};

describe('chain time', () => {
  test('demo#2 each tick sets the chain time to the fake clock plus the time offset', async () => {
    const test = await startTestChain();
    const { clock } = test;
    const offsets = await [1, 2, 3, 4, 5].reduce<Promise<readonly number[]>>(async (previous) => {
      const seen = await previous;
      const { chainTime, timeOffset } = await tickOnce(test);

      expect(chainTime).toBe(secondsOf(clock.now()) + timeOffset);

      return [...seen, chainTime];
    }, Promise.resolve([]));

    expect(offsets).toHaveLength(5);
    expect(offsets[4]).toBeGreaterThan(offsets[0] ?? 0);
  });

  test('demo#2 a tick never moves the chain time back', async () => {
    const test = await startTestChain();
    const { chain, clock } = test;
    const before = await tickOnce(test);
    const published = nextSnapshot(chain.subscribe);

    clock.set(clock.now() - 10e3);
    test.timer.fire();
    const after = await published;

    expect(after.chainTime).toBe(before.chainTime);
  });

  test('demo#4 the chain time control moves the chain time forward 60 s', async () => {
    const test = await startTestChain();
    const { chain, clock } = test;
    const logBefore = chain.messageLog();

    await chain.testControls.moveChainTime(60);

    expect(chain.snapshot().chainTime).toBe(secondsOf(clock.now()) + 60);
    expect(chain.snapshot().timeOffset).toBe(60);
    const times = await [1, 2, 3].reduce<Promise<readonly number[]>>(async (previous) => {
      const seen = await previous;
      const { chainTime } = await tickOnce(test);

      expect(chainTime).toBe(secondsOf(clock.now()) + 60);

      return [...seen, chainTime];
    }, Promise.resolve([]));
    expect(times).toHaveLength(3);
    expect(chain.messageLog()).toEqual(logBefore);
  });

  test('demo#2 a tick waits for a running send', async () => {
    const clock = createFakeClock();
    const timer = createFakeTimer();
    const clockReads = { count: 0 };
    const countingClock: Clock = {
      now: () => {
        clockReads.count += 1;

        return clock.now();
      },
    };
    const run = createSerialRunner();
    const chain = await createSimulatedChain({ clock: countingClock, timer, run });
    const order: string[] = [];
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ticked = nextSnapshot(chain.subscribe).then(() => order.push('tick'));
    const readsAtStart = clockReads.count;

    const job = run(async () => {
      order.push('job start');
      await released;
      order.push('job end');
    });
    clock.advance(1e3);
    timer.fire();

    expect(clockReads.count).toBe(readsAtStart);
    release();
    await job;
    await ticked;
    expect(order).toEqual(['job start', 'job end', 'tick']);
    expect(clockReads.count).toBeGreaterThan(readsAtStart);
  });

  test('demo#2 a block runs one tick at its start', async () => {
    const clock = createFakeClock();
    const timer = createFakeTimer();
    const run = createSerialRunner();
    const chain = await createSimulatedChain({ clock, timer, run, blockMs: 400 });
    await chain.testControls.moveChainTime(60);

    clock.advance(1200);
    timer.fire();
    await run(async () => undefined);

    expect(timer.intervals()).toEqual([400]);
    expect(chain.blockNumber()).toBe(1);
    expect(chain.snapshot().chainTime).toBe(secondsOf(clock.now()) + 60);
  });

  test('demo#2 a failed tick goes to the error handler and the next tick still runs', async () => {
    const clock = createFakeClock();
    const timer = createFakeTimer();
    const errors: unknown[] = [];
    let reportError: () => void = () => undefined;
    const failed = new Promise<void>((resolve) => {
      reportError = resolve;
    });
    const chain = await createSimulatedChain({
      clock,
      timer,
      onError: (error) => {
        errors.push(error);
        reportError();
      },
    });
    const failure = new Error('listener failed');
    const stopBad = chain.subscribe(() => {
      throw failure;
    });

    clock.advance(1e3);
    timer.fire();
    await failed;
    stopBad();
    const published = nextSnapshot(chain.subscribe);
    clock.advance(1e3);
    timer.fire();
    const snapshot = await published;

    expect(errors).toEqual([failure]);
    expect(snapshot.chainTime).toBe(secondsOf(clock.now()));
  });
});
