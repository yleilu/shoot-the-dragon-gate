import { describe, expect, test } from 'bun:test';
import { nextCardsList } from './filler';
import { fullShoe, removeCard } from './shoe-copy';

// A random source that always gives `value`, from 0 (inclusive) to 1 (exclusive).
const fixed = (value: number) => (): number => value;

describe('demo#4 the next cards list of the next cards control', () => {
  test('demo#4 with no waiting turn the list is the cards of the ranks, with no filler', () => {
    expect(nextCardsList([2, 8, 4], fullShoe(1), false, fixed(0))).toEqual({ values: [2, 8, 4], filler: false });
  });

  test('demo#4 with a waiting turn the filler comes first, then the cards of the ranks', () => {
    const { values, filler } = nextCardsList([2, 8, 4], fullShoe(1), true, fixed(0));

    expect(filler).toBe(true);
    expect(values.slice(1)).toEqual([2, 8, 4]);
    // The first card that the shoe holds, less the cards of the ranks: value 0.
    expect(values[0]).toBe(0);
  });

  test('demo#4 the filler is never a card that the ranks need', () => {
    // With 0.999, the pick is the last card left: value 51, unless a rank needs it.
    expect(nextCardsList([12, 12, 12], fullShoe(1), true, fixed(0.999)).values).toEqual([51, 12, 25, 38]);
    const onlyOne = [...Array<number>(52).fill(0)];
    onlyOne[5] = 1;
    onlyOne[9] = 1;
    // The shoe holds 5 and 9. The rank 5 needs value 5, so the filler is 9.
    expect(nextCardsList([5], onlyOne, true, fixed(0)).values).toEqual([9, 5]);
  });

  test('demo#4 the filler follows the random source over the cards that are left', () => {
    const shoe = removeCard(fullShoe(1), 0);
    // 51 cards are left, less the 3 cards of the ranks: 48 cards. 0.5 picks the 25th of them.
    const { values } = nextCardsList([2, 8, 4], shoe, true, fixed(0.5));
    const pool = Array.from({ length: 52 }, (_, value) => value).filter((value) => ![0, 2, 8, 4].includes(value));

    expect(values[0]).toBe(pool[24]);
  });
});
