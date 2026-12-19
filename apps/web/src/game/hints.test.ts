import { describe, expect, test } from 'bun:test';
import { hintOf } from './hints';

describe('hintOf', () => {
  test('demo#8 the hint of a quick step shows the step, its amount and the max bet', () => {
    expect(hintOf('quickStep', { step: '75%', amount: '7.50', maxBet: '2.00' })).toBe(
      '75% is 7.50 DGS, above the max bet of 2.00 DGS. A larger pot or a larger balance raises the max bet.',
    );
  });

  test('demo#8 the hint of a stepper button shows the label and the value of the stepper', () => {
    expect(hintOf('stepper', { label: 'Deck count', value: '16' })).toBe(
      'Deck count stops at 16, one step outside the values that the lobby accepts. Press the other button of the stepper.',
    );
  });
});
