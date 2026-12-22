import { describe, expect, test } from 'bun:test';
import { fillSlots } from './error-texts';
import { DISABLED_HINTS, ESTIMATED_TIME_HINT, SEATED_WITHDRAW_HINT, SHORT_TURN_TIME_HINT, TIME_READOUT_HINT, hintOf } from './hints';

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

describe('the prediction wait hint', () => {
  test('demo#15 the prediction wait hint names the kind and the player of the predicted message', () => {
    expect(hintOf('predictionWait', { kind: 'Timeout', player: 'Alice' })).toBe(
      'The chain did not confirm the Timeout of Alice yet. The confirmation enables this control.',
    );
  });
});

describe('the estimated time hint', () => {
  test('demo#14 the estimated time hint names the kind of the last predicted message that ends a round', () => {
    expect(fillSlots(ESTIMATED_TIME_HINT, { kind: 'Timeout' })).toBe(
      'Estimated from the send time of the Timeout plus the turn time. The round start on the chain sets the turn deadline.',
    );
  });
});

describe('Move DGS hints', () => {
  test('demo#8 the Max hint and the seated Withdraw hint have the texts of demo.md', () => {
    expect(DISABLED_HINTS.maxUnread).toBe('The console did not read this balance yet. The first read enables Max.');
    expect(SEATED_WITHDRAW_HINT).toBe(
      'A seated player cannot withdraw. Press Leave first. Press to see the table refuse it: 1500 SeatedWithdraw.',
    );
  });
});
