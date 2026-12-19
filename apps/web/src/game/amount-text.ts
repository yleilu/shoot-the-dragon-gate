import { parseDgs } from './format';

/** The largest `coins` value of a message: 2^120 − 1 smallest units (demo.md *Reactions*). */
export const MAX_COINS = 2n ** 120n - 1n;

/** A console refusal of an amount text (demo.md *Reactions*, *Console refusals*, kind 1). */
export type AmountRefusal =
  | { readonly ok: false; readonly code: 'C1'; readonly name: 'NotAnAmount'; readonly text: string }
  | { readonly ok: false; readonly code: 'C2'; readonly name: 'NegativeAmount'; readonly text: string }
  | { readonly ok: false; readonly code: 'C3'; readonly name: 'TooManyDecimals'; readonly text: string; readonly decimals: number }
  | { readonly ok: false; readonly code: 'C4'; readonly name: 'AmountTooLarge'; readonly text: string }
  | { readonly ok: false; readonly code: 'C7'; readonly name: 'ZeroAmount'; readonly text: string };

export type AmountCheck = { readonly ok: true; readonly amount: bigint } | AmountRefusal;

export interface AmountField {
  /** True for the Deposit and the Withdraw field. The blind field skips the zero check. */
  readonly zeroCheck: boolean;
}

const NEGATIVE = /^-\d+(?:\.\d+)?$/;
const LONG_FRACTION = /^\d+\.(\d{10,})$/;

/**
 * Checks the text of an amount field in the order of demo.md *Console refusals*, kind 1, on the
 * text with no space at its start or end.
 *
 * @param raw - The text of the field.
 * @param field - The zero check of the field.
 * @returns The amount in smallest units, or the console refusal.
 */
export const checkAmountText = (raw: string, { zeroCheck }: AmountField): AmountCheck => {
  const text = raw.trim();
  if (NEGATIVE.test(text)) {
    return { ok: false, code: 'C2', name: 'NegativeAmount', text };
  }
  const longFraction = LONG_FRACTION.exec(text);
  if (longFraction !== null) {
    return { ok: false, code: 'C3', name: 'TooManyDecimals', text, decimals: (longFraction[1] ?? '').length };
  }
  const amount = parseDgs(text);
  if (amount === null) {
    return { ok: false, code: 'C1', name: 'NotAnAmount', text };
  }
  if (zeroCheck && amount === 0n) {
    return { ok: false, code: 'C7', name: 'ZeroAmount', text };
  }

  return amount > MAX_COINS ? { ok: false, code: 'C4', name: 'AmountTooLarge', text } : { ok: true, amount };
};
