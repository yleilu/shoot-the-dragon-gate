import { describe, expect, test } from 'bun:test';
import { START_MS, startTestChain, tickAt } from '../chain/simulated/support';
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
});
