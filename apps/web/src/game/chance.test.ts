import { describe, expect, test } from 'bun:test';
import { rankOf } from './cards';
import { tileChances } from './chance';
import { shoeWith } from './test-support';

const counts = (tiles: ReturnType<typeof tileChances>) =>
  Object.fromEntries(tiles.map((entry) => [entry.tile, entry.cards]));

describe('chance', () => {
  test('demo#1 tileChances counts the cards of each outcome in the shoe copy', () => {
    const tiles = tileChances(2, 8, shoeWith({ 2: 0, 8: 0 }));
    expect(counts(tiles)).toEqual({ between: 20, outside: 24, post: 6 });
    expect(tiles.every((entry) => entry.total === 50)).toBe(true);
  });

  test('demo#1 tileChances reads the ranks of gate cards with a suit above 0', () => {
    const tiles = tileChances(rankOf(15), rankOf(21), shoeWith({ 15: 0, 21: 0 }));
    expect(counts(tiles)).toEqual({ between: 20, outside: 24, post: 6 });
  });

  test('demo#1 tileChances gives above, below and same for equal ranks', () => {
    const tiles = tileChances(5, 5, shoeWith({ 5: 0, 18: 0 }));
    expect(counts(tiles)).toEqual({ above: 28, below: 20, same: 2 });
    expect(tiles.map((entry) => entry.tile)).toEqual(['above', 'below', 'same']);
  });
});
