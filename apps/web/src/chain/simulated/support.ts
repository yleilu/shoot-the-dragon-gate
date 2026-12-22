import { Cell } from '@ton/core';
import type { Transaction } from '@ton/core';
import { defaultConfig, loadConfig, updateConfig } from '@ton/sandbox';
import type { Blockchain, BlockchainTransaction } from '@ton/sandbox';
import { tableCopyOf, tableTransactionOf } from '../../../../backend/src/table-fold';
import type { TableCopy, TableTransaction } from '../../../../backend/src/table-fold';
import { feePricesOf } from '@stdg/contracts-ts';
import type { FeePrices } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import type { Clock, Timer } from '../clock';
import { createSerialRunner } from '../serial';
import type { SerialRunner } from '../serial';
import type { ChainSnapshot, OpenLogEntry, PlayerResult, PlayerView, TableParamsInput, TableView } from '../types';
import { createSimulatedChain } from './chain';
import type { SimulatedChain } from './chain';
import { startSimulated } from './start';
import type { SimulatedWorld } from './start';

/** The fee prices of the default config of `@ton/sandbox`, the config of each started chain. */
export const DEFAULT_FEE_PRICES: FeePrices = feePricesOf(Cell.fromBase64(defaultConfig));

/** Doubles the five fee prices of the basechain: parameters 21 and 25 (docs/knowledge/ton-test-fee-config.md). */
export const doublePrices = (blockchain: Blockchain): void => {
  const params = loadConfig(blockchain.config);
  const gas = params[21].anon0;
  const forward = params[25].anon0;
  if (gas.kind !== 'GasLimitsPrices_gas_flat_pfx' || gas.other.kind !== 'GasLimitsPrices_gas_prices_ext') {
    throw new Error('The default config has a different gas prices layout');
  }
  blockchain.setConfig(
    updateConfig(
      blockchain.config,
      {
        ...params[21],
        anon0: { ...gas, flat_gas_price: gas.flat_gas_price * 2n, other: { ...gas.other, gas_price: gas.other.gas_price * 2n } },
      },
      {
        ...params[25],
        anon0: {
          ...forward,
          lump_price: forward.lump_price * 2n,
          bit_price: forward.bit_price * 2n,
          _cell_price: forward._cell_price * 2n,
        },
      },
    ),
  );
};

/** The fake time that each chain test starts at. */
export const START_MS = Date.parse('2026-12-19T12:00:00Z');

export interface FakeClock extends Clock {
  readonly set: (ms: number) => void;
  readonly advance: (ms: number) => void;
}

export interface FakeTimer extends Timer {
  /** Runs each registered job one time. */
  readonly fire: () => void;
  /** The interval of each registered `every` job, in milliseconds. */
  readonly intervals: () => readonly number[];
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
  const jobs = new Map<() => void, number>();
  const once = new Set<() => void>();

  return {
    after: (_ms, run) => {
      once.add(run);

      return () => {
        once.delete(run);
      };
    },
    every: (ms, run) => {
      jobs.set(run, ms);

      return () => {
        jobs.delete(run);
      };
    },
    fire: () => {
      [...jobs.keys()].forEach((run) => run());
      [...once].forEach((run) => {
        once.delete(run);
        run();
      });
    },
    intervals: () => [...jobs.values()],
  };
};

export interface TestChain {
  readonly chain: SimulatedChain;
  /** The world of the chain, for the getters that a snapshot does not show. */
  readonly world: SimulatedWorld;
  readonly clock: FakeClock;
  readonly timer: FakeTimer;
  /** The serial runner of the chain. A test queues an empty job on it to wait for the queued jobs. */
  readonly run: SerialRunner;
}

export interface TestChainOptions {
  readonly maintainerTon?: bigint;
  readonly playerTon?: Readonly<Partial<Record<string, bigint>>>;
  readonly testTableVersion?: string;
  /** The block interval in milliseconds. The default is 0. */
  readonly blockMs?: number;
}

/**
 * The random seed of each test chain (`testing.md` intent 3). The emulator replaces a seed of 32 zero
 * bytes, the default of `@ton/sandbox`, with new random bytes for each transaction. So a test chain
 * needs a seed that is not zero, else each random draw of a table differs from run to run.
 */
const TEST_RANDOM_SEED = Buffer.alloc(32, 1);

/** Starts a simulated chain on a fake clock at `START_MS`, a fake timer and a fixed random seed. */
export const startTestChain = async (options: TestChainOptions = {}): Promise<TestChain> => {
  const clock = createFakeClock();
  const timer = createFakeTimer();
  const run = createSerialRunner();
  const { blockMs, ...worldOptions } = options;
  const world = await startSimulated({ nowSeconds: Math.floor(START_MS / 1e3), ...worldOptions });
  world.blockchain.random = TEST_RANDOM_SEED;
  const chain = await createSimulatedChain({ clock, timer, world, run, blockMs });

  return { chain, world, clock, timer, run };
};

/** Waits until each serial job that is queued now ends. */
export const jobsDone = (run: SerialRunner): Promise<void> => run(async () => undefined);

/** Keeps the result of `action` when it comes. */
export const watch = <T>(action: Promise<T>): { result: T | null } => {
  const seen: { result: T | null } = { result: null };
  void action.then((value) => {
    seen.result = value;
  });

  return seen;
};

/** Moves the fake clock one block interval, fires the timer and waits for the block job. */
export const nextBlock = async ({ clock, timer, run }: TestChain, blockMs: number): Promise<void> => {
  clock.advance(blockMs);
  timer.fire();
  await jobsDone(run);
};

// A limit on the blocks of one action, so that a trace that never ends fails the test.
const MAX_BLOCKS = 30;

/** Runs blocks until `action` gives its result. Gives the result. */
export const settleInBlocks = async <T>(test: TestChain, blockMs: number, action: Promise<T>): Promise<T> => {
  const seen = watch(action);
  await jobsDone(test.run);
  for (let blocks = 0; seen.result === null && blocks < MAX_BLOCKS; blocks += 1) {
    await nextBlock(test, blockMs);
  }
  if (seen.result === null) {
    throw new Error(`The action got no result in ${MAX_BLOCKS} blocks`);
  }

  return seen.result;
};

/** Gives the result of an action: at once, or after the blocks that it needs. */
export type Settle = <T>(action: Promise<T>) => Promise<T>;

/** The `Settle` of a chain with a block interval above 0. */
export const inBlocks =
  (test: TestChain, blockMs: number): Settle =>
  (action) =>
    settleInBlocks(test, blockMs, action);

/** One transaction of a trace and the block in which it ran. */
export interface Hop {
  readonly transaction: BlockchainTransaction;
  readonly block: number;
}

/** Records each transaction that a block steps, with the number of that block. */
export const recordHops = ({ world, chain }: Pick<TestChain, 'world' | 'chain'>): Hop[] => {
  const hops: Hop[] = [];
  const { blockchain } = world;
  const open = blockchain.sendMessageIter.bind(blockchain);
  blockchain.sendMessageIter = async (message, params) => {
    const steps = await open(message, params);
    const iterator = {
      next: async () => {
        const step = await steps.next();
        if (step.done !== true) {
          hops.push({ transaction: step.value, block: chain.blockNumber() });
        }

        return step;
      },
      [Symbol.asyncIterator]: () => iterator,
    };

    return iterator;
  };

  return hops;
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

/** The wallet of one player of the world. */
export const walletOf = (world: SimulatedWorld, name: string): SimulatedWorld['players'][number]['wallet'] => {
  const found = world.players.find((player) => player.name === name);
  if (found === undefined) {
    throw new Error(`Unknown player ${name}`);
  }

  return found.wallet;
};

/** The wallet view of one player in the current snapshot. Simulated mode reads each balance, so none is `null`. */
export const playerOf = (chain: SimulatedChain, name: string): PlayerView & { readonly ton: bigint; readonly dgs: bigint } => {
  const player = chain.snapshot().players.find((candidate) => candidate.name === name);
  if (player === undefined) {
    throw new Error(`The snapshot has no player ${name}`);
  }
  if (player.ton === null || player.dgs === null) {
    throw new Error(`The snapshot has no balance of the player ${name}`);
  }

  return { ...player, ton: player.ton, dgs: player.dgs };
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

// The `Settle` of a chain with a block interval of 0: each action has its result in the send.
const atOnce: Settle = (action) => action;

/**
 * Bob and Alice each deposit `deposits` on the test table, the queue is set, then Bob joins, then
 * Alice joins. So Bob is on turn with the first two cards of the queue. With blocks, `settle` runs the
 * blocks of each action.
 */
export const seatTwo = async (
  chain: SimulatedChain,
  options: { readonly queue: readonly number[]; readonly deposits?: bigint; readonly settle?: Settle },
): Promise<string> => {
  const { queue, deposits = 50n * UNIT, settle = atOnce } = options;
  const { address } = testTableOf(chain);
  expectOk('Bob deposit', await settle(chain.deposit('Bob', address, deposits)));
  expectOk('Alice deposit', await settle(chain.deposit('Alice', address, deposits)));
  expectOk('SetNextCards', await settle(chain.testControls.setNextCards(address, queue)));
  expectOk('Bob join', await settle(chain.join('Bob', address)));
  expectOk('Alice join', await settle(chain.join('Alice', address)));

  return address;
};

/** The table transaction of a sandbox transaction: the bodies of its external out messages, in the order of the sends. */
export const tableTransactionOfSandbox = (transaction: Transaction): TableTransaction =>
  tableTransactionOf({
    lt: transaction.lt,
    events: transaction.outMessages
      .values()
      .flatMap(({ info, body }) => (info.type === 'external-out' ? [{ createdLt: info.createdLt, body }] : []))
      .sort((a, b) => (a.createdLt < b.createdLt ? -1 : 1))
      .map(({ body }) => body.toBoc().toString('base64')),
  });

/** The name of an event, with its outcome or its reason, for example `RoundEnded:6`. */
export const kindOf = (event: TableTransaction['events'][number]): string => {
  if ('outcome' in event) {
    return `${event.$}:${event.outcome}`;
  }

  return 'reason' in event ? `${event.$}:${event.reason}` : event.$;
};

/** The copy of the test table from its real getters, at the lt `lastLt`. */
export const copyFromGetters = async ({ world }: TestChain, lastLt: bigint): Promise<TableCopy> => {
  const table = world.testTable;
  const [seats, balances, ledger, round] = await Promise.all([
    table.getSeats(),
    table.getBalances(),
    table.getLedger(),
    table.getRound(),
  ]);

  return tableCopyOf({ seats, balances, ledger, round }, lastLt);
};
