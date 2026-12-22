import { describe, expect, test } from 'bun:test';
import type { LoggedMessage } from './chain';
import type { ChainSnapshot, LastTimeout } from '../types';
import { expectOk, inBlocks, nextBlock, seatTwo, startTestChain, testTableOf, tickAt } from './support';

const BLOCK_MS = 400;

const QUEUE = [2, 8, 1, 9];

const timeoutsOf = (log: readonly LoggedMessage[]): readonly LoggedMessage[] =>
  log.filter(({ op }) => op === 'Timeout');

/** Seats Bob and Alice and gives the round id and the turn deadline of Bob's round, in ms. */
const seatBob = async (test: Awaited<ReturnType<typeof startTestChain>>) => {
  const address = await seatTwo(test.chain, { queue: QUEUE });
  const { roundId, turn } = testTableOf(test.chain);
  if (turn === null) {
    throw new Error('No turn after the joins');
  }

  return { address, roundId, deadlineMs: turn.deadline * 1e3 };
};

describe('simulated maintainer', () => {
  test('demo#2 round#6 the maintainer sends no Timeout before the turn deadline', async () => {
    const test = await startTestChain();
    const { deadlineMs } = await seatBob(test);

    await tickAt(test, deadlineMs - 1e3);

    expect(timeoutsOf(test.chain.messageLog())).toEqual([]);
    expect(testTableOf(test.chain).turn).toMatchObject({ player: 'Bob' });
    expect(testTableOf(test.chain).lastTimeout).toBeNull();
  });

  test('demo#2 round#6 the maintainer sends a Timeout with the current round id at the deadline', async () => {
    const test = await startTestChain();
    const { roundId, deadlineMs } = await seatBob(test);
    await tickAt(test, deadlineMs - 1e3);

    const snapshot = await tickAt(test, deadlineMs);

    expect(timeoutsOf(test.chain.messageLog())).toEqual([
      expect.objectContaining({ from: 'maintainer', roundId, ok: true }),
    ]);
    const table = testTableOf(test.chain);
    expect(table.lastTimeout).toEqual({ roundId, state: 'confirmed' });
    expect(snapshot.maintainer.timeoutsSent).toBe(1);
    expect(table.turn).toMatchObject({ player: 'Alice', gate1: 1, gate2: 9 });
    expect(table.history[0]).toMatchObject({ roundId, player: 'Bob', gate1: 2, gate2: 8, outcome: 'timeout' });
  });

  test('demo#2 the maintainer sends no Timeout for a round that already ended', async () => {
    const test = await startTestChain();
    const { address, deadlineMs } = await seatBob(test);
    await tickAt(test, deadlineMs - 1e3);

    expectOk('Bob pass', await test.chain.pass('Bob', address));
    await tickAt(test, deadlineMs);
    await tickAt(test, deadlineMs + 1e3);

    expect(timeoutsOf(test.chain.messageLog())).toEqual([]);
    expect(testTableOf(test.chain).turn).toMatchObject({ player: 'Alice' });
  });

  test('demo#6 a maintainer below the Timeout reserve sends no Timeout', async () => {
    const test = await startTestChain({ maintainerTon: 50_000_000n });
    const { roundId, deadlineMs } = await seatBob(test);

    await tickAt(test, deadlineMs);
    const snapshot = await tickAt(test, deadlineMs + 1e3);

    expect(timeoutsOf(test.chain.messageLog())).toEqual([]);
    expect(snapshot.maintainer).toMatchObject({ state: 'too low', timeoutsSent: 0 });
    expect(testTableOf(test.chain).turn).toMatchObject({ player: 'Bob' });

    expectOk('maintainer faucet', await test.chain.testControls.faucetMaintainer());

    const log = test.chain.messageLog();
    expect(log.at(-2)).toMatchObject({ from: 'operator', ok: true });
    expect(log.at(-1)).toMatchObject({ from: 'maintainer', op: 'Timeout', roundId, ok: true });
    expect(testTableOf(test.chain).lastTimeout).toEqual({ roundId, state: 'confirmed' });
    expect(testTableOf(test.chain).turn).toMatchObject({ player: 'Alice' });
  });

  test('demo#2 one Timeout for each round in flight', async () => {
    const test = await startTestChain({ blockMs: BLOCK_MS });
    const address = await seatTwo(test.chain, { queue: QUEUE, settle: inBlocks(test, BLOCK_MS) });
    // The snapshot that the page got at the start of the last block.
    let published: ChainSnapshot | null = null;
    test.chain.subscribe((snapshot) => {
      published = snapshot;
    });
    const publishedOf = (): ChainSnapshot => {
      if (published === null) {
        throw new Error('No snapshot was published');
      }

      return published;
    };
    const { roundId, turn } = testTableOf(test.chain);
    test.clock.set((turn?.deadline ?? 0) * 1e3);
    await nextBlock(test, BLOCK_MS);
    expect(test.chain.snapshot().maintainer.timeoutsSent).toBe(1);
    const sendBlock = test.chain.blockNumber();

    // A move of the chain time reads the upkeep state again while the Timeout waits on the list.
    await test.chain.testControls.moveChainTime(1);

    const states: { block: number; timeouts: number; sent: number; lastTimeout: LastTimeout | null }[] = [];
    while (timeoutsOf(test.chain.messageLog()).length === 0 && states.length < 30) {
      await nextBlock(test, BLOCK_MS);
      const snapshot = publishedOf();
      states.push({
        block: test.chain.blockNumber(),
        timeouts: timeoutsOf(test.chain.messageLog()).length,
        sent: snapshot.maintainer.timeoutsSent,
        lastTimeout: snapshot.tables.find((table) => table.address === address)?.lastTimeout ?? null,
      });
    }

    const [timeout] = timeoutsOf(test.chain.messageLog());
    const finality = (timeout?.lastBlock ?? 0) + 1;
    expect(timeout).toMatchObject({ roundId, ok: true, block: sendBlock + 1 });
    expect(finality - sendBlock).toBeGreaterThan(3);
    expect(states.at(-1)).toEqual({ block: finality, timeouts: 1, sent: 1, lastTimeout: { roundId, state: 'confirmed' } });
    states.slice(0, -1).forEach((state) => {
      expect(state).toMatchObject({ timeouts: 0, sent: 1, lastTimeout: { roundId, state: 'sent' } });
    });
  });
});
