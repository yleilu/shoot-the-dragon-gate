import { describe, expect, test } from 'bun:test';
import { UNIT } from '../game/format';
import { expectOk, seatTwo, START_MS, startTestChain, tickAt } from '../chain/simulated/support';
import { cardKey, cardReactionsOf, chainAtom, createAppStore, pressAtom, snapshotAtom, turnInputAtom, actionReactionsAtom } from './atoms';
import { sendingReaction } from '../game/reactions';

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

    expect(input).toEqual({ bet: UNIT, choice: 'high' });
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
    expect(inAlicesRound).toEqual({ bet: UNIT, choice: 'low' });
    stopFollow();
    chain.stop();
  });
});

describe('card reactions', () => {
  const TABLE = '0:table';

  test('demo#10 a card key holds table, round and player', () => {
    expect(cardKey(TABLE, 12n, 'Bob')).toBe('card|0:table|12|Bob');
    expect(cardKey(TABLE, 12n, 'Bob')).not.toBe(cardKey(TABLE, 13n, 'Bob'));
    expect(cardKey(TABLE, 12n, 'Bob')).not.toBe(cardKey('0:other', 12n, 'Bob'));
  });

  test('demo#10 a card reaction of Bob does not replace the reaction of Alice', async () => {
    const testChain = await startTestChain();
    const store = createAppStore(testChain.chain);
    store.set(pressAtom, cardKey(TABLE, 5n, 'Alice'), { player: 'Alice', action: 'Shoot', bet: UNIT }, sendingReaction());
    store.set(pressAtom, cardKey(TABLE, 6n, 'Bob'), { player: 'Bob', action: 'Pass' }, sendingReaction());

    const reactions = store.get(actionReactionsAtom);

    expect(cardReactionsOf(reactions, TABLE, 'Alice').map(({ input }) => input.action)).toEqual(['Shoot']);
    expect(cardReactionsOf(reactions, TABLE, 'Bob').map(({ input }) => input.action)).toEqual(['Pass']);
    expect(cardReactionsOf(reactions, '0:other', 'Alice')).toEqual([]);
    testChain.chain.stop();
  });

  test('demo#10 a later card action of the same player at the same table replaces the earlier reaction, in any round', async () => {
    const testChain = await startTestChain();
    const store = createAppStore(testChain.chain);
    store.set(pressAtom, cardKey(TABLE, 5n, 'Alice'), { player: 'Alice', action: 'Shoot', bet: UNIT }, sendingReaction());
    store.set(pressAtom, cardKey(TABLE, 7n, 'Alice'), { player: 'Alice', action: 'Pass' }, sendingReaction());

    const shown = cardReactionsOf(store.get(actionReactionsAtom), TABLE, 'Alice');

    expect(shown.map(({ input }) => input.action)).toEqual(['Pass']);
    testChain.chain.stop();
  });
});
