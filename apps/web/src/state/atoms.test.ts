import { describe, expect, test } from 'bun:test';
import { UNIT } from '../game/format';
import { expectOk, seatTwo, START_MS, startTestChain, testTableOf, tickAt } from '../chain/simulated/support';
import { chainAtom, createAppStore, snapshotAtom, turnInputAtom } from './atoms';

describe('app atoms', () => {
  test('demo#6 snapshotAtom follows the snapshots of the chain connection', async () => {
    const testChain = await startTestChain();
    const store = createAppStore(testChain.chain);
    const stopFollow = store.sub(snapshotAtom, () => undefined);

    await tickAt(testChain, START_MS + 3e3);

    expect(store.get(chainAtom)).toBe(testChain.chain);
    expect(store.get(snapshotAtom).chainTime).toBe(START_MS / 1e3 + 3);
    stopFollow();
    testChain.chain.stop();
  });
});

describe('turnInputAtom', () => {
  test('demo#1 the turn input starts at the blind of the table with the choice High', async () => {
    const testChain = await startTestChain();
    const store = createAppStore(testChain.chain);
    const [table] = testChain.chain.snapshot().tables;
    if (table === undefined) {
      throw new Error('The snapshot has no test table');
    }

    const input = store.get(turnInputAtom(table.address));

    expect(input).toEqual({ bet: table.config.blind, choice: 'high' });
    expect(turnInputAtom(table.address)).toBe(turnInputAtom(table.address));
    testChain.chain.stop();
  });

  test('demo#1 the turn input resets to the blind and the default side at each new round id', async () => {
    const testChain = await startTestChain();
    const { chain } = testChain;
    const store = createAppStore(chain);
    // Bob: 3♠ 9♠. Alice: Q♠ Q♥, so more cards are below the gates.
    const table = await seatTwo(chain, { queue: [2, 8, 11, 24] });
    const stopFollow = store.sub(turnInputAtom(table), () => undefined);
    const written = { bet: 5n * UNIT, choice: 'high' } as const;

    store.set(turnInputAtom(table), written);
    const inBobsRound = store.get(turnInputAtom(table));
    expectOk('Bob pass', await chain.pass('Bob', table));
    const inAlicesRound = store.get(turnInputAtom(table));

    expect(inBobsRound).toEqual(written);
    expect(inAlicesRound).toEqual({ bet: testTableOf(chain).config.blind, choice: 'low' });
    stopFollow();
    chain.stop();
  });
});
