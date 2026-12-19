import { describe, expect, test } from 'bun:test';
import { startTestChain, testTableOf } from './support';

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
      { from: 'operator', to: address, op: 'SetNextCards', cards: [5, 18, 31], roundId: null, ok: true },
      { from: 'operator', to: address, op: 'SetNextCards', cards: [], roundId: null, ok: true },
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
