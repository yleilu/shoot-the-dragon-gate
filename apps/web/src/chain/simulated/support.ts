import { UNIT } from '../../game/format';
import type { Clock, Timer } from '../clock';
import type { ChainSnapshot, OpenLogEntry, PlayerResult, PlayerView, TableParamsInput, TableView } from '../types';
import { createSimulatedChain } from './chain';
import type { SimulatedChain } from './chain';
import { startSimulated } from './start';
import type { SimulatedWorld } from './start';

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
  /** The world of the chain, for the getters that a snapshot does not show. */
  readonly world: SimulatedWorld;
  readonly clock: FakeClock;
  readonly timer: FakeTimer;
}

export interface TestChainOptions {
  readonly maintainerTon?: bigint;
  readonly playerTon?: Readonly<Partial<Record<string, bigint>>>;
  readonly testTableVersion?: string;
}

/** Starts a simulated chain on a fake clock at `START_MS` and a fake timer. */
export const startTestChain = async (options: TestChainOptions = {}): Promise<TestChain> => {
  const clock = createFakeClock();
  const timer = createFakeTimer();
  const world = await startSimulated({ nowSeconds: Math.floor(START_MS / 1e3), ...options });
  const chain = await createSimulatedChain({ clock, timer, world });

  return { chain, world, clock, timer };
};

/** Sets the fake clock to `ms`, fires the timer and waits for the snapshot of that tick. */
export const tickAt = ({ chain, clock, timer }: TestChain, ms: number): Promise<ChainSnapshot> => {
  const published = new Promise<ChainSnapshot>((resolve) => {
    const stop = chain.subscribe((snapshot) => {
      stop();
      resolve(snapshot);
    });
  });
  clock.set(ms);
  timer.fire();

  return published;
};

/** The view of the test table in the current snapshot. */
export const testTableOf = (chain: SimulatedChain): TableView => {
  const [table] = chain.snapshot().tables;
  if (table === undefined) {
    throw new Error('The snapshot has no test table');
  }

  return table;
};

/** The wallet view of one player in the current snapshot. */
export const playerOf = (chain: SimulatedChain, name: string): PlayerView => {
  const player = chain.snapshot().players.find((candidate) => candidate.name === name);
  if (player === undefined) {
    throw new Error(`The snapshot has no player ${name}`);
  }

  return player;
};

/** The table balance of one player on the test table. */
export const tableBalanceOf = (chain: SimulatedChain, name: string): bigint =>
  testTableOf(chain).balances.get(playerOf(chain, name).address) ?? 0n;

/** Fails the test with the step name when an action is refused, by a contract or by the console. */
export const expectOk = (step: string, result: PlayerResult): void => {
  if (!result.ok) {
    throw new Error(`${step} failed with ${'exitCode' in result ? result.exitCode : result.code} ${result.name}`);
  }
};

/** Sends an open and gives its log entry. Fails the test on a console refusal, which sends no open. */
export const openSent = async (chain: SimulatedChain, opener: string, params: TableParamsInput): Promise<OpenLogEntry> => {
  const entry = await chain.openTable(opener, params);
  if (!('result' in entry)) {
    throw new Error(`The open of ${opener} got the console refusal ${entry.code} ${entry.name}`);
  }

  return entry;
};

/**
 * Bob and Alice each deposit `deposits` on the test table, the queue is set, then Bob joins, then
 * Alice joins. So Bob is on turn with the first two cards of the queue.
 */
export const seatTwo = async (
  chain: SimulatedChain,
  options: { readonly queue: readonly number[]; readonly deposits?: bigint },
): Promise<string> => {
  const { queue, deposits = 50n * UNIT } = options;
  const { address } = testTableOf(chain);
  expectOk('Bob deposit', await chain.deposit('Bob', address, deposits));
  expectOk('Alice deposit', await chain.deposit('Alice', address, deposits));
  expectOk('SetNextCards', await chain.testControls.setNextCards(address, queue));
  expectOk('Bob join', await chain.join('Bob', address));
  expectOk('Alice join', await chain.join('Alice', address));

  return address;
};
