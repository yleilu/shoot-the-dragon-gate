import { describe, expect, test } from 'bun:test';
import { fullShoe, removeCard } from './shoe-copy';
import { pickCardValues } from './suits';
import { shoeWith } from './test-support';

describe('suits', () => {
  test('demo#4 pickCardValues gives each repeat of a rank the next suit', () => {
    expect(pickCardValues([5, 5, 5], fullShoe(1))).toEqual([5, 18, 31]);
  });

  test('demo#4 pickCardValues skips a suit that the shoe no longer holds', () => {
    expect(pickCardValues([5], removeCard(fullShoe(1), 5))).toEqual([18]);
  });

  test('demo#4 pickCardValues uses suit 0 when the shoe holds no card of the rank', () => {
    expect(pickCardValues([5], shoeWith({ 5: 0, 18: 0, 31: 0, 44: 0 }))).toEqual([5]);
  });

  test('demo#4 pickCardValues counts the earlier cards of the list in a multi-deck shoe', () => {
    expect(pickCardValues([5, 5, 5], fullShoe(2))).toEqual([5, 5, 18]);
  });
});
