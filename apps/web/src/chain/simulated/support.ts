import type { Clock, Timer } from '../clock';
import { createSimulatedChain } from './chain';
import type { SimulatedChain } from './chain';

/** The fake time that each chain test starts at. */
export const START_MS = Date.parse('2026-12-19T12:00:00Z');

export interface FakeClock extends Clock {
  readonly set: (ms: number) => void;
  readonly advance: (ms: number) => void;
}

export interface FakeTimer extends Timer {
  /** Runs each registered job one time. */
  readonly fire: () => void;
}

/** A clock that moves only through `set` and `advance`. */
export const createFakeClock = (startMs: number = START_MS): FakeClock => {
  let now = startMs;

  return {
    now: () => now,
    set: (ms) => {
      now = ms;
    },
    advance: (ms) => {
      now += ms;
    },
  };
};

/** A timer that runs its jobs only through `fire`. */
export const createFakeTimer = (): FakeTimer => {
  const jobs = new Set<() => void>();

  return {
    every: (_ms, run) => {
      jobs.add(run);

      return () => {
        jobs.delete(run);
      };
    },
    fire: () => {
      jobs.forEach((run) => run());
    },
  };
};

export interface TestChain {
  readonly chain: SimulatedChain;
  readonly clock: FakeClock;
  readonly timer: FakeTimer;
}

/** Starts a simulated chain on a fake clock at `START_MS` and a fake timer. */
export const startTestChain = async (options: { readonly maintainerTon?: bigint } = {}): Promise<TestChain> => {
  const clock = createFakeClock();
  const timer = createFakeTimer();
  const chain = await createSimulatedChain({ clock, timer, maintainerTon: options.maintainerTon });

  return { chain, clock, timer };
};
