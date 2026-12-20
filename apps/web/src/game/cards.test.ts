import { describe, expect, test } from 'bun:test';
import { cardLabel, isAdjacent, RANK_NAMES, rankOf, suitOf } from './cards';

describe('cards', () => {
  test('demo#4 cardLabel, rankOf and suitOf read a card value', () => {
    expect(cardLabel(0)).toBe('A♠');
    expect(cardLabel(22)).toBe('10♥');
    expect(cardLabel(51)).toBe('K♣');
    expect(rankOf(44)).toBe(5);
    expect(suitOf(44)).toBe(3);
    expect(RANK_NAMES).toHaveLength(13);
  });

  test('demo#4 isAdjacent compares ranks, also for cards of a suit above 0', () => {
    expect(isAdjacent(rankOf(17), rankOf(5))).toBe(true);
    expect(isAdjacent(rankOf(5), rankOf(17))).toBe(true);
    expect(isAdjacent(rankOf(12), rankOf(0))).toBe(false);
    expect(isAdjacent(rankOf(18), rankOf(5))).toBe(false);
  });
});
