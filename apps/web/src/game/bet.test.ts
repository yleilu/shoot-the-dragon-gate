import { describe, expect, test } from 'bun:test';
import { defaultSide, maxBet, quickSteps } from './bet';
import { UNIT } from './format';
import { shoeWith } from './test-support';

describe('bet', () => {
  test('demo#1 maxBet takes the smaller of the pot and the share of the balance', () => {
    expect(maxBet(10n * UNIT, 6n * UNIT, true)).toBe(2n * UNIT);
    expect(maxBet(10n * UNIT, 6n * UNIT, false)).toBe(3n * UNIT);
    expect(maxBet(UNIT, 99n * UNIT, false)).toBe(UNIT);
    expect(maxBet(UNIT, 7n, true)).toBe(2n);
  });

  test('demo#1 quickSteps disables each step above the max bet', () => {
    expect(quickSteps(10n * UNIT, UNIT, 2n * UNIT)).toEqual([
      { label: 'Min', amount: UNIT, disabled: false },
      { label: '25%', amount: 2_500_000_000n, disabled: true },
      { label: '50%', amount: 5n * UNIT, disabled: true },
      { label: '75%', amount: 7_500_000_000n, disabled: true },
      { label: 'Max', amount: 2n * UNIT, disabled: false },
    ]);
  });

  test('demo#1 quickSteps rounds a part of the pot down and enables each step within the max', () => {
    const steps = quickSteps(10n, 1n, 10n);
    expect(steps.map((step) => step.amount)).toEqual([1n, 2n, 5n, 7n, 10n]);
    expect(steps.every((step) => !step.disabled)).toBe(true);
  });

  test('demo#1 defaultSide selects the side with more cards, High on a tie', () => {
    expect(defaultSide(5, shoeWith({}))).toBe('high');
    expect(defaultSide(9, shoeWith({}))).toBe('low');
    const none = Object.fromEntries(Array.from({ length: 52 }, (_, value) => [value, 0]));
    const tie = shoeWith({ ...none, 5: 1, 7: 1 });
    expect(defaultSide(6, tie)).toBe('high');
  });
});
