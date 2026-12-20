import { describe, expect, test } from 'bun:test';
import { UNIT } from '../../game/format';
import type { TurnView } from '../types';
import { seatTwo, startTestChain, testTableOf } from './support';

// Bob shoots on the queue cards, so the table draws the gates of Alice at random.
const turnAfterRandomDraws = async (): Promise<TurnView | null> => {
  const { chain } = await startTestChain();
  const address = await seatTwo(chain, { queue: [2, 8, 4] });
  await chain.shoot('Bob', address, UNIT, null);

  return testTableOf(chain).turn;
};

describe('test chain', () => {
  test('testing#3 two test chains with the same messages draw the same random cards', async () => {
    const turns = await Promise.all([turnAfterRandomDraws(), turnAfterRandomDraws(), turnAfterRandomDraws()]);

    expect(turns[0]).not.toBeNull();
    expect(turns[1]).toEqual(turns[0]);
    expect(turns[2]).toEqual(turns[0]);
  });
});
