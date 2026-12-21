import { describe, expect, test } from 'bun:test';
import type { BlockchainTransaction } from '@ton/sandbox';
import { UNIT } from '../../game/format';
import type { SerialRunner } from '../serial';
import type { PlayerResult } from '../types';
import { createBlocks } from './blocks';
import type { SimulatedChain } from './chain';
import type { SimulatedWorld } from './start';
import { expectOk, startTestChain, testTableOf, walletOf } from './support';
import type { FakeClock, FakeTimer } from './support';

const BLOCK_MS = 400;
// A limit on the blocks of one test, so that a trace that never ends fails the test.
const MAX_BLOCKS = 30;

const secondsOf = (ms: number): number => Math.floor(ms / 1e3);

interface BlockTest {
  readonly chain: SimulatedChain;
  readonly world: SimulatedWorld;
  readonly clock: FakeClock;
  readonly timer: FakeTimer;
  readonly run: SerialRunner;
  readonly address: string;
  /** The chain time of each block, by block number. */
  readonly times: Map<number, number>;
}

/** One transaction of a trace and the block in which it ran. */
interface Hop {
  readonly transaction: BlockchainTransaction;
  readonly block: number;
}

/**
 * Starts a chain with a block interval of 400 ms. Bob and Alice deposit and join the test table
 * through the blocks, so Bob is on turn.
 */
const startSeated = async (): Promise<BlockTest> => {
  const started = await startTestChain({ blockMs: BLOCK_MS });
  const { address } = testTableOf(started.chain);
  const test: BlockTest = { ...started, address, times: new Map() };
  expectOk('Bob deposit', await settle(test, test.chain.deposit('Bob', address, 50n * UNIT)));
  expectOk('Alice deposit', await settle(test, test.chain.deposit('Alice', address, 50n * UNIT)));
  expectOk('SetNextCards', await test.chain.testControls.setNextCards(address, [2, 8, 1, 9, 3, 10]));
  expectOk('Bob join', await settle(test, test.chain.join('Bob', address)));
  expectOk('Alice join', await settle(test, test.chain.join('Alice', address)));

  return test;
};

/** Waits until each serial job that is queued now ends. */
const jobsDone = (run: SerialRunner): Promise<void> => run(async () => undefined);

/** Moves the fake clock one block interval, fires the timer and waits for the block job. */
const nextBlock = async ({ chain, clock, timer, run, times }: BlockTest): Promise<void> => {
  clock.advance(BLOCK_MS);
  timer.fire();
  await jobsDone(run);
  times.set(chain.blockNumber(), secondsOf(clock.now()));
};

/** Records each transaction that a block steps, with the number of that block. */
const recordHops = ({ world, chain }: BlockTest): Hop[] => {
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

/** Keeps the result of `action` when it comes. */
const watch = (action: Promise<PlayerResult>): { result: PlayerResult | null } => {
  const seen: { result: PlayerResult | null } = { result: null };
  void action.then((value) => {
    seen.result = value;
  });

  return seen;
};

/** Runs blocks until `action` gives its result. Gives the result. */
const settle = async (test: BlockTest, action: Promise<PlayerResult>): Promise<PlayerResult> => {
  const seen = watch(action);
  await jobsDone(test.run);
  for (let blocks = 0; seen.result === null && blocks < MAX_BLOCKS; blocks += 1) {
    await nextBlock(test);
  }
  if (seen.result === null) {
    throw new Error(`The action got no result in ${MAX_BLOCKS} blocks`);
  }

  return seen.result;
};

const lastEntry = (chain: SimulatedChain, op: string) => {
  const entry = [...chain.messageLog()].reverse().find((message) => message.op === op);
  if (entry === undefined) {
    throw new Error(`The message log has no ${op}`);
  }

  return entry;
};

describe('blocks of the simulated chain', () => {
  test('demo#2 one hop per block', async () => {
    const test = await startSeated();
    const hops = recordHops(test);
    const sendBlock = test.chain.blockNumber();
    const seen = watch(test.chain.pass('Bob', test.address));
    await jobsDone(test.run);

    expect(test.chain.messageLog().some(({ op }) => op === 'Pass')).toBe(false);
    expect(hops).toEqual([]);

    const blockOfResult: number[] = [];
    const historyAt = new Map<number, number>();
    const passEntries = (): number => testTableOf(test.chain).history.filter((entry) => entry.kind === 'round').length;
    const historyBefore = passEntries();
    for (let blocks = 0; seen.result === null && blocks < MAX_BLOCKS; blocks += 1) {
      await nextBlock(test);
      historyAt.set(test.chain.blockNumber(), passEntries() - historyBefore);
      if (seen.result !== null) {
        blockOfResult.push(test.chain.blockNumber());
      }
    }

    const entry = lastEntry(test.chain, 'Pass');
    expect(seen.result).toEqual({ ok: true });
    expect(entry.block).toBe(sendBlock + 1);
    expect(hops[0]?.block).toBe(sendBlock + 1);
    expect(hops[0]?.transaction.inMessage?.info.type).toBe('external-in');
    const blockOf = new Map(hops.map(({ transaction, block }) => [transaction, block]));
    hops.slice(1).forEach(({ transaction, block }) => {
      const parent = transaction.parent === undefined ? undefined : blockOf.get(transaction.parent);
      expect(parent).toBeDefined();
      expect(block).toBe((parent ?? 0) + 1);
    });
    hops.forEach(({ transaction, block }) => {
      expect(transaction.now).toBe(test.times.get(block) ?? -1);
    });
    expect(hops.at(-1)?.block).toBe(entry.lastBlock);
    expect(entry.lastBlock).toBeGreaterThan(entry.block);
    expect(blockOfResult).toEqual([entry.lastBlock + 1]);
    // The snapshot read at the end of the last block holds the entry, and the snapshot of the block before does not.
    expect(historyAt.get(entry.lastBlock - 1)).toBe(0);
    expect(historyAt.get(entry.lastBlock)).toBe(1);
  });

  test('demo#2 a Deposit takes more blocks than a Pass', async () => {
    const test = await startSeated();

    expect(await settle(test, test.chain.pass('Bob', test.address))).toEqual({ ok: true });
    expect(await settle(test, test.chain.deposit('Alice', test.address, UNIT))).toEqual({ ok: true });

    const span = (op: string): number => {
      const { block, lastBlock } = lastEntry(test.chain, op);

      return lastBlock - block;
    };
    expect(span('AskToTransfer')).toBeGreaterThan(span('Pass'));
  });

  test('demo#2 messages of one block run in list order', async () => {
    const test = await startSeated();
    const hops = recordHops(test);

    const sendBlock = test.chain.blockNumber();
    void test.chain.pass('Bob', test.address);
    void test.chain.deposit('Alice', test.address, UNIT);
    await jobsDone(test.run);

    expect(hops).toEqual([]);

    await nextBlock(test);

    const firstBlock = hops.filter(({ block }) => block === sendBlock + 1).map(({ transaction }) => String(transaction.inMessage?.info.dest));
    expect(firstBlock).toEqual([walletOf(test.world, 'Bob').address.toString(), walletOf(test.world, 'Alice').address.toString()]);
  });

  test('demo#2 blockMs 0 keeps the result in the send', async () => {
    const { chain, world } = await startTestChain();
    const blocks = createBlocks(world.blockchain, 0);
    const pending = Symbol('pending');

    const sent = await blocks.enqueue(() =>
      walletOf(world, 'Bob').send({ to: walletOf(world, 'Alice').address, value: UNIT, bounce: false }),
    );

    const settled = await Promise.race([sent.settled, Promise.resolve(pending)]);
    expect(settled).not.toBe(pending);
    expect(settled === pending ? 0 : settled.transactions.length).toBeGreaterThan(0);
    expect(await sent.firstBlock).toBe(0);
    expect(await sent.lastBlock).toBe(0);
    expect(blocks.current()).toBe(0);

    expect(await chain.deposit('Alice', chain.snapshot().tables[0]?.address ?? '', UNIT)).toEqual({ ok: true });
    expect(chain.blockNumber()).toBe(0);
    expect(lastEntry(chain, 'AskToTransfer')).toMatchObject({ block: 0, lastBlock: 0 });
  });
});
