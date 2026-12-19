import { describe, expect, test } from 'bun:test';
import { applyRoundStarted, cardsIn, fullShoe, removeCard } from './shoe-copy';
import { shoeWith } from './test-support';

describe('shoe copy', () => {
  test('demo#4 fullShoe holds the deck count of every value', () => {
    expect(fullShoe(2)).toEqual(Array(52).fill(2));
    expect(cardsIn(fullShoe(3))).toBe(156);
  });

  test('demo#4 removeCard returns a copy with one card less and keeps the input', () => {
    const shoe = fullShoe(1);
    const next = removeCard(shoe, 7);
    expect(next[7]).toBe(0);
    expect(shoe[7]).toBe(1);
    expect(removeCard(next, 7)[7]).toBe(0);
  });

  test('demo#4 shoeWith replaces the counts of the given values only', () => {
    const shoe = shoeWith({ 3: 0, 4: 2 });
    expect(shoe[3]).toBe(0);
    expect(shoe[4]).toBe(2);
    expect(shoe[5]).toBe(1);
  });

  test('demo#4 applyRoundStarted reshuffles before the gates when fewer than half remain', () => {
    const emptied = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [i + 25, 0]));
    const low = shoeWith(emptied);
    expect(cardsIn(low)).toBe(25);
    expect(cardsIn(applyRoundStarted(low, 1, 0, 1))).toBe(50);

    const half = shoeWith(Object.fromEntries(Array.from({ length: 26 }, (_, i) => [i + 26, 0])));
    expect(cardsIn(half)).toBe(26);
    expect(cardsIn(applyRoundStarted(half, 1, 0, 1))).toBe(24);
  });

  test('demo#4 applyRoundStarted removes both gate cards from a full shoe', () => {
    const next = applyRoundStarted(fullShoe(1), 1, 3, 9);
    expect(next[3]).toBe(0);
    expect(next[9]).toBe(0);
    expect(cardsIn(next)).toBe(50);
  });
});
