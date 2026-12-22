import { describe, expect, test } from 'bun:test';
import { UNIT } from '../../game/format';
import type { LoggedMessage, SimulatedChain } from './chain';
import { expectOk, inBlocks, jobsDone, nextBlock, seatTwo, startTestChain, testTableOf, tickAt } from './support';
import type { Settle } from './support';

describe('next cards', () => {
  test('demo#4 SetNextCards replaces the queue and an empty list clears it', async () => {
    const { chain } = await startTestChain();
    const { address } = testTableOf(chain);

    const set = await chain.testControls.setNextCards(address, [5, 18, 31]);
    const queueAfterSet = testTableOf(chain).queueCopy;
    const cleared = await chain.testControls.setNextCards(address, []);

    expect(set).toEqual({ ok: true });
    expect(queueAfterSet).toEqual([5, 18, 31]);
    expect(cleared).toEqual({ ok: true });
    expect(testTableOf(chain).queueCopy).toEqual([]);
    expect(chain.messageLog().filter(({ op }) => op === 'SetNextCards')).toEqual([
      { from: 'operator', to: address, op: 'SetNextCards', cards: [5, 18, 31], roundId: null, ok: true, block: 0, lastBlock: 0 },
      { from: 'operator', to: address, op: 'SetNextCards', cards: [], roundId: null, ok: true, block: 0, lastBlock: 0 },
    ]);
  });

  test('demo#4 a card that the shoe does not hold gives 1702 NotInShoe', async () => {
    const { chain } = await startTestChain();
    const { address } = testTableOf(chain);
    expect(await chain.testControls.setNextCards(address, [7])).toEqual({ ok: true });

    const result = await chain.testControls.setNextCards(address, [5, 5]);

    expect(result).toEqual({ ok: false, exitCode: 1702, name: 'NotInShoe' });
    expect(testTableOf(chain).queueCopy).toEqual([7]);
  });
});

// The Post preset (3 9 9) as ranks, A = 0.
const POST = [2, 8, 8];

/** The SetNextCards and the turn messages of the log, from `start` on, as op and cards. */
const opsFrom = (log: readonly LoggedMessage[], start: number): readonly { op: string; cards: readonly number[] | null; ok: boolean }[] =>
  log.slice(start).map(({ op, cards, ok }) => ({ op, cards, ok }));

/** The ranks of the gates of the turn on the chain. */
const turnRanks = (chain: SimulatedChain): readonly number[] => {
  const { turn } = testTableOf(chain);
  if (turn === null) {
    throw new Error('No turn waits');
  }

  return [turn.gate1 % 13, turn.gate2 % 13];
};

/** Seats Bob, Alice and, with `three`, Carol. Bob is on turn with 3♠ 9♠ (2 and 8). */
const seatPlayers = async (chain: SimulatedChain, three: boolean, settle?: Settle): Promise<string> => {
  const address = await seatTwo(chain, { queue: [2, 8], settle });
  if (three) {
    expectOk('Carol deposit', await chain.deposit('Carol', address, 50n * UNIT));
    expectOk('Carol join', await chain.join('Carol', address));
  }

  return address;
};

describe('demo#4 Send of the next cards control during a waiting turn', () => {
  test('demo#4 before the first Join, Send sends the cards of the ranks with no filler', async () => {
    const { chain } = await startTestChain();
    const { address } = testTableOf(chain);

    expect(await chain.testControls.sendNextCards(address, [2, 8, 4])).toEqual({ ok: true });

    expect(chain.messageLog().at(-1)).toMatchObject({ op: 'SetNextCards', cards: [2, 8, 4], ok: true });
    expect(testTableOf(chain)).toMatchObject({ queueCopy: [2, 8, 4], queueFiller: false, nextCardsResult: { ok: true } });
  });

  test('demo#4 with a waiting turn, the filler is the hit card of that turn and the next round gets the ranks', async () => {
    const { chain } = await startTestChain();
    const address = await seatPlayers(chain, false);

    expect(await chain.testControls.sendNextCards(address, POST)).toEqual({ ok: true });
    const sent = chain.messageLog().at(-1)?.cards ?? [];
    expect(sent).toHaveLength(4);
    expect(sent.slice(1).map((value) => value % 13)).toEqual(POST);
    expect(testTableOf(chain)).toMatchObject({ queueCopy: sent, queueFiller: true });

    expectOk('Bob shoot', await chain.shoot('Bob', address, UNIT, null));

    expect(testTableOf(chain).history[0]).toMatchObject({ kind: 'round', player: 'Bob', hitCard: sent[0] });
    expect(turnRanks(chain)).toEqual([2, 8]);
    expect(testTableOf(chain)).toMatchObject({ queueCopy: sent.slice(3), queueFiller: false });
  });

  test('demo#4 before a Pass of the player on turn, the chain connection drops the filler', async () => {
    const { chain } = await startTestChain();
    const address = await seatPlayers(chain, false);
    expectOk('send', await chain.testControls.sendNextCards(address, POST));
    const sent = chain.messageLog().at(-1)?.cards ?? [];
    const start = chain.messageLog().length;

    expectOk('Bob pass', await chain.pass('Bob', address));

    expect(opsFrom(chain.messageLog(), start)).toEqual([
      { op: 'SetNextCards', cards: sent.slice(1), ok: true },
      { op: 'Pass', cards: null, ok: true },
    ]);
    expect(turnRanks(chain)).toEqual([2, 8]);
    expect(testTableOf(chain).nextCardsResult).toEqual({ ok: true });
  });

  test('demo#4 a Pass with no filler in the queue copy sends no extra SetNextCards', async () => {
    const { chain } = await startTestChain();
    const address = await seatPlayers(chain, false);
    expectOk('raw set', await chain.testControls.setNextCards(address, [3, 9, 22]));
    const start = chain.messageLog().length;

    expectOk('Bob pass', await chain.pass('Bob', address));

    expect(opsFrom(chain.messageLog(), start)).toEqual([{ op: 'Pass', cards: null, ok: true }]);
  });

  test('demo#4 before the Timeout of the simulated maintainer, the chain connection drops the filler', async () => {
    const test = await startTestChain();
    const { chain } = test;
    const address = await seatPlayers(chain, false);
    expectOk('send', await chain.testControls.sendNextCards(address, POST));
    const sent = chain.messageLog().at(-1)?.cards ?? [];
    const deadline = testTableOf(chain).turn?.deadline ?? 0;
    const start = chain.messageLog().length;

    await tickAt(test, deadline * 1e3);

    expect(opsFrom(chain.messageLog(), start)).toEqual([
      { op: 'SetNextCards', cards: sent.slice(1), ok: true },
      { op: 'Timeout', cards: null, ok: true },
    ]);
    expect(turnRanks(chain)).toEqual([2, 8]);
  });

  test('demo#4 before a Leave of the player on turn, the chain connection drops the filler', async () => {
    const { chain } = await startTestChain();
    const address = await seatPlayers(chain, true);
    expectOk('send', await chain.testControls.sendNextCards(address, POST));
    const sent = chain.messageLog().at(-1)?.cards ?? [];
    const start = chain.messageLog().length;

    expectOk('Bob leave', await chain.leave('Bob', address));

    expect(opsFrom(chain.messageLog(), start)).toEqual([
      { op: 'SetNextCards', cards: sent.slice(1), ok: true },
      { op: 'Leave', cards: null, ok: true },
    ]);
    expect(turnRanks(chain)).toEqual([2, 8]);
  });

  test('demo#4 a Leave of a player not on turn keeps the filler', async () => {
    const { chain } = await startTestChain();
    const address = await seatPlayers(chain, true);
    expectOk('send', await chain.testControls.sendNextCards(address, POST));
    const start = chain.messageLog().length;

    expectOk('Carol leave', await chain.leave('Carol', address));

    expect(opsFrom(chain.messageLog(), start)).toEqual([{ op: 'Leave', cards: null, ok: true }]);
    expect(testTableOf(chain).queueFiller).toBe(true);
  });

  test('demo#4 after a refused Pass, the chain connection sends the earlier list again, filler first', async () => {
    // The maintainer cannot pay for a Timeout, so the turn stays expired and the table refuses the Pass.
    const test = await startTestChain({ maintainerTon: 1n });
    const { chain } = test;
    const address = await seatPlayers(chain, false);
    expectOk('send', await chain.testControls.sendNextCards(address, POST));
    const earlier = chain.messageLog().at(-1)?.cards ?? [];
    await tickAt(test, (testTableOf(chain).turn?.deadline ?? 0) * 1e3);
    const start = chain.messageLog().length;

    expect(await chain.pass('Bob', address)).toEqual({ ok: false, exitCode: 1302, name: 'TurnExpired' });

    expect(opsFrom(chain.messageLog(), start)).toEqual([
      { op: 'SetNextCards', cards: earlier.slice(1), ok: true },
      { op: 'Pass', cards: null, ok: false },
      { op: 'SetNextCards', cards: earlier, ok: true },
    ]);
    expect(testTableOf(chain)).toMatchObject({ queueCopy: earlier, queueFiller: true });
  });

  test('demo#4 demo#2 the filler guard with blocks', async () => {
    const blockMs = 400;
    const test = await startTestChain({ maintainerTon: 1n, blockMs });
    const { chain } = test;
    const settle = inBlocks(test, blockMs);
    const address = await seatPlayers(chain, false, settle);
    expectOk('send', await settle(chain.testControls.sendNextCards(address, POST)));
    const earlier = chain.messageLog().at(-1)?.cards ?? [];
    test.clock.set((testTableOf(chain).turn?.deadline ?? 0) * 1e3);
    await nextBlock(test, blockMs);
    const start = chain.messageLog().length;

    expect(await settle(chain.pass('Bob', address))).toEqual({ ok: false, exitCode: 1302, name: 'TurnExpired' });
    await jobsDone(test.run);
    for (let blocks = 0; chain.messageLog().length < start + 3 && blocks < 30; blocks += 1) {
      await nextBlock(test, blockMs);
    }

    const messages = chain.messageLog().slice(start);
    expect(opsFrom(messages, 0)).toEqual([
      { op: 'SetNextCards', cards: earlier.slice(1), ok: true },
      { op: 'Pass', cards: null, ok: false },
      { op: 'SetNextCards', cards: earlier, ok: true },
    ]);
    const [drop, pass, again] = messages;
    // The SetNextCards and the Pass go on the list of one block, the SetNextCards first (demo.md *Next cards control*).
    expect(pass?.block).toBe(drop?.block ?? -1);
    // The SetNextCards with the earlier list goes on the list of the block after the result of the Pass.
    expect(again?.block).toBe((pass?.lastBlock ?? 0) + 2);
    expect(testTableOf(chain)).toMatchObject({ queueCopy: earlier, queueFiller: true });
  });

  test('demo#4 demo#2 after a Timeout ends the round, a refused Pass sends the earlier list no more', async () => {
    const blockMs = 400;
    const test = await startTestChain({ blockMs });
    const { chain } = test;
    const settle = inBlocks(test, blockMs);
    const address = await seatPlayers(chain, false, settle);
    expectOk('send', await settle(chain.testControls.sendNextCards(address, POST)));
    const earlier = chain.messageLog().at(-1)?.cards ?? [];
    const { roundId, turn } = testTableOf(chain);
    // The Pass goes on the list before the turn deadline, and it reaches the table after the deadline.
    test.clock.set((turn?.deadline ?? 0) * 1e3 - blockMs);
    const start = chain.messageLog().length;

    expect(await settle(chain.pass('Bob', address))).toEqual({ ok: false, exitCode: 1302, name: 'TurnExpired' });
    await jobsDone(test.run);
    for (let blocks = 0; blocks < 5; blocks += 1) {
      await nextBlock(test, blockMs);
    }

    const messages = chain.messageLog().slice(start);
    expect(messages.filter(({ op }) => op === 'Timeout')).toEqual([expect.objectContaining({ roundId, ok: true })]);
    expect(messages.filter(({ op, cards }) => op === 'SetNextCards' && cards?.length === earlier.length)).toEqual([]);
    expect(testTableOf(chain).roundId).toBe(roundId + 1n);
    expect(turnRanks(chain)).toEqual([2, 8]);
    expect(testTableOf(chain)).toMatchObject({ queueCopy: earlier.slice(3), queueFiller: false });
  });
});
