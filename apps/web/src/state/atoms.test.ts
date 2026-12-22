import { describe, expect, test } from 'bun:test';
import { createStore } from 'jotai';
import { UNIT } from '../game/format';
import { expectOk, seatTwo, START_MS, startTestChain, tickAt } from '../chain/simulated/support';
import { sendingReaction } from '../game/reactions';
import type { RollbackView } from '../chain/types';
import { ackRoundAtom, actionReactionsAtom, cardKey, cardReactionsOf, chainAtom, createAppStore, predictedAckAtom, pressAtom, rollbackAcksAtom, snapshotAtom, turnInputAtom, unackRoundAtom } from './atoms';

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

    expect(cardReactionsOf(reactions, TABLE, 'Alice', null).map(({ input }) => input.action)).toEqual(['Shoot']);
    expect(cardReactionsOf(reactions, TABLE, 'Bob', null).map(({ input }) => input.action)).toEqual(['Pass']);
    expect(cardReactionsOf(reactions, '0:other', 'Alice', null)).toEqual([]);
    testChain.chain.stop();
  });

  test('demo#10 a later card action of the same player at the same table replaces the earlier reaction, in any round', async () => {
    const testChain = await startTestChain();
    const store = createAppStore(testChain.chain);
    store.set(pressAtom, cardKey(TABLE, 5n, 'Alice'), { player: 'Alice', action: 'Shoot', bet: UNIT }, sendingReaction());
    store.set(pressAtom, cardKey(TABLE, 7n, 'Alice'), { player: 'Alice', action: 'Pass' }, sendingReaction());

    const shown = cardReactionsOf(store.get(actionReactionsAtom), TABLE, 'Alice', null);

    expect(shown.map(({ input }) => input.action)).toEqual(['Pass']);
    testChain.chain.stop();
  });

  test('demo#10 the row shows no card reaction while the card shows its screen, and never an older entry', async () => {
    const testChain = await startTestChain();
    const store = createAppStore(testChain.chain);
    store.set(pressAtom, cardKey(TABLE, 5n, 'Alice'), { player: 'Alice', action: 'Shoot', bet: UNIT }, sendingReaction());
    store.set(pressAtom, cardKey(TABLE, 7n, 'Alice'), { player: 'Alice', action: 'Pass' }, sendingReaction());
    const reactions = store.get(actionReactionsAtom);

    expect(cardReactionsOf(reactions, TABLE, 'Alice', cardKey(TABLE, 7n, 'Alice'))).toEqual([]);
    expect(cardReactionsOf(reactions, TABLE, 'Alice', cardKey(TABLE, 8n, 'Alice')).map(({ input }) => input.action)).toEqual(['Pass']);
    // The older entry of round 5 never shows, also when the card shows the latest screen.
    expect(cardReactionsOf(reactions, TABLE, 'Alice', cardKey(TABLE, 5n, 'Alice')).map(({ input }) => input.action)).toEqual(['Pass']);
    testChain.chain.stop();
  });
});

describe('predictedAckAtom', () => {
  test('demo#14 an acknowledged predicted round stays per table until its rollback removes it', () => {
    const store = createStore();

    store.set(ackRoundAtom, 'table-a', 1n);
    store.set(ackRoundAtom, 'table-a', 2n);
    store.set(ackRoundAtom, 'table-b', 1n);
    expect([...(store.get(predictedAckAtom).get('table-a') ?? [])]).toEqual([1n, 2n]);

    store.set(unackRoundAtom, 'table-a', 1n);

    expect([...(store.get(predictedAckAtom).get('table-a') ?? [])]).toEqual([2n]);
    expect([...(store.get(predictedAckAtom).get('table-b') ?? [])]).toEqual([1n]);
  });
});

describe('rollbackAcksAtom', () => {
  const rollback = (order: number, roundId: bigint, overrides: Partial<RollbackView> = {}): RollbackView => ({
    hash: `h${order}`,
    kind: 'timeout',
    roundId,
    player: 'Alice',
    reason: 'exitCode',
    exitCode: 1304,
    order,
    afterSeq: 0,
    initial: false,
    ...overrides,
  });
  const rounds = (store: ReturnType<typeof createStore>, table: string): bigint[] => [...(store.get(predictedAckAtom).get(table) ?? [])];

  test('demo#14 a rollback of a Timeout cancels the acknowledgment of its round one time only', () => {
    const store = createStore();
    store.set(ackRoundAtom, 'table-a', 1n);
    const first = [rollback(1, 1n)];

    store.set(rollbackAcksAtom, 'table-a', first);
    // The positive case: the new rollback cancels the acknowledgment.
    expect(rounds(store, 'table-a')).toEqual([]);

    // A new acknowledgment of the same round stays when the same rollbacks come again, and when a later rollback of a different round comes.
    store.set(ackRoundAtom, 'table-a', 1n);
    store.set(rollbackAcksAtom, 'table-a', first);
    store.set(rollbackAcksAtom, 'table-a', [rollback(2, 2n), ...first]);

    expect(rounds(store, 'table-a')).toEqual([1n]);
  });

  test('demo#14 a rollback of a different kind or of the first state message cancels no acknowledgment', () => {
    const store = createStore();
    store.set(ackRoundAtom, 'table-a', 1n);
    store.set(ackRoundAtom, 'table-b', 1n);

    store.set(rollbackAcksAtom, 'table-a', [rollback(2, 1n, { kind: 'pass' }), rollback(1, 1n, { initial: true })]);
    store.set(rollbackAcksAtom, 'table-b', [rollback(1, 1n)]);

    expect(rounds(store, 'table-a')).toEqual([1n]);
    expect(rounds(store, 'table-b')).toEqual([]);
  });
});
