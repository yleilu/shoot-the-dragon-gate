import { minTon } from '@stdg/contracts-ts/src/fees';
import type { FeePrices } from '@stdg/contracts-ts/src/fees';

/** The state of the maintainer wallet (demo.md, *Maintainer status*). */
export type MaintainerState = 'ok' | 'low' | 'tooLow' | 'lostContact';

// The balance is ok from this many Timeout reserves (demo.md, *Maintainer status*: a design value of the console).
const OK_FACTOR = 10n;
// The TON for the fees of the maintainer wallet in the Timeout reserve: 0.01 TON (demo.md, *Terms*).
const WALLET_FEE_RESERVE = 10_000_000n;

/**
 * The state of the maintainer wallet from its TON balance (demo.md, *Maintainer status*).
 *
 * @param balance - The TON balance, or null after a failed read of the maintainer wallet.
 * @param reserve - The Timeout reserve.
 * @returns `ok` from 10 reserves, `low` from 1 reserve, `tooLow` below 1 reserve, `lostContact` for a failed read.
 */
export const maintainerState = (balance: bigint | null, reserve: bigint): MaintainerState => {
  if (balance === null) {
    return 'lostContact';
  }
  if (balance >= OK_FACTOR * reserve) {
    return 'ok';
  }

  return balance >= reserve ? 'low' : 'tooLow';
};

/**
 * The Timeout reserve: the minimum TON of a Timeout plus 0.01 TON for the fees of the maintainer
 * wallet (demo.md, *Terms*).
 *
 * @param prices - The fee prices of the chain.
 */
export const timeoutReserve = (prices: FeePrices): bigint => minTon('Timeout', prices) + WALLET_FEE_RESERVE;
