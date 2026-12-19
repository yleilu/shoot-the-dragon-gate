import { describe, expect, test } from 'bun:test';
import { checkAmountText, MAX_COINS } from './amount-text';
import { UNIT } from './format';

const MONEY_FIELD = { zeroCheck: true } as const;
const BLIND_FIELD = { zeroCheck: false } as const;

describe('checkAmountText', () => {
  test('demo#8 a DGS amount passes with its value, also with spaces at its start and end', () => {
    expect(checkAmountText('2.5', MONEY_FIELD)).toEqual({ ok: true, amount: 2_500_000_000n });
    expect(checkAmountText(' 12 ', MONEY_FIELD)).toEqual({ ok: true, amount: 12n * UNIT });
    expect(checkAmountText('0.000000001', MONEY_FIELD)).toEqual({ ok: true, amount: 1n });
  });

  test('demo#8 a leading "-" before a number gives C2 NegativeAmount', () => {
    expect(checkAmountText('-5', MONEY_FIELD)).toEqual({ ok: false, code: 'C2', name: 'NegativeAmount', text: '-5' });
    expect(checkAmountText('-0.0000000001', MONEY_FIELD)).toMatchObject({ code: 'C2' });
  });

  test('demo#8 a number with more than 9 decimals gives C3 TooManyDecimals with the count of decimals', () => {
    expect(checkAmountText('0.0000000001', MONEY_FIELD)).toEqual({
      ok: false,
      code: 'C3',
      name: 'TooManyDecimals',
      text: '0.0000000001',
      decimals: 10,
    });
  });

  test.each(['', 'abc', '1,5', '1.2.3', '.5', '1.', '-abc', '1e3'])('demo#8 the text "%s" gives C1 NotAnAmount', (text) => {
    expect(checkAmountText(text, MONEY_FIELD)).toEqual({ ok: false, code: 'C1', name: 'NotAnAmount', text });
  });

  test('demo#8 an amount of 0 gives C7 ZeroAmount in the Deposit and the Withdraw field', () => {
    expect(checkAmountText('0', MONEY_FIELD)).toEqual({ ok: false, code: 'C7', name: 'ZeroAmount', text: '0' });
    expect(checkAmountText('0.000', MONEY_FIELD)).toMatchObject({ code: 'C7' });
  });

  test('demo#8 the blind field skips the zero check, so the lobby refuses a blind of 0', () => {
    expect(checkAmountText('0', BLIND_FIELD)).toEqual({ ok: true, amount: 0n });
  });

  test('demo#8 an amount above 2^120 − 1 smallest units gives C4 AmountTooLarge, and the largest amount passes', () => {
    expect(MAX_COINS).toBe(2n ** 120n - 1n);
    expect(checkAmountText('1329227995784915872903807060.280344575', MONEY_FIELD)).toEqual({ ok: true, amount: MAX_COINS });
    expect(checkAmountText('1329227995784915872903807060.280344576', MONEY_FIELD)).toMatchObject({ code: 'C4' });
    expect(checkAmountText('2000000000000000000000000000', BLIND_FIELD)).toEqual({
      ok: false,
      code: 'C4',
      name: 'AmountTooLarge',
      text: '2000000000000000000000000000',
    });
  });
});
