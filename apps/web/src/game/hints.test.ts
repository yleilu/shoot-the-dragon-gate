import { describe, expect, test } from 'bun:test';
import { SHORT_TURN_TIME_HINT, TIME_READOUT_HINT, hintOf } from './hints';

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

  test('demo#8 the hint of an unknown player shows the short address', () => {
    expect(hintOf('unknownPlayer', { onTurn: '0:abab…12cd' })).toBe(
      'This browser has no key for 0:abab…12cd. The browser that holds the key can act for this player.',
    );
  });

  test('demo#8 the testnet hints have the texts of demo.md', () => {
    expect(TIME_READOUT_HINT).toBe(
      'A message reaches the chain some seconds after the press. A Shoot or a Pass close to the turn deadline can get 1302 TurnExpired.',
    );
    expect(SHORT_TURN_TIME_HINT).toBe(
      '5 s is too short in testnet mode. A waiting screen on the on-turn card can leave the next player too little time to act.',
    );
  });
});
