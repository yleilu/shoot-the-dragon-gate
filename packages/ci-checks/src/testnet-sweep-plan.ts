import { toNano } from '@ton/core';
import type { Address } from '@ton/core';

import type { Destination } from './testnet-sweep-keys';

/** The TON that each source keeps after its transfer. */
export const RESERVE = toNano('0.05');
/** The most destinations in one transfer. Wallet v5r1 allows 255 actions. The sweep keeps it small. */
export const MAX_DESTINATIONS = 4;

// The fee estimate of one transfer: the external message and the compute phase of the wallet, then the
// forward fee of each internal message. Measured in the sandbox: about 0.0005 TON for 1 destination and
// 0.001 TON for 4. The estimate keeps a wide margin. The sandbox test checks that it covers the real fee.
const BASE_FEE = toNano('0.01');
const FEE_PER_DESTINATION = toNano('0.002');

/** The fee estimate of one transfer with `count` destinations, in nanoton. */
export const transferFee = (count: number): bigint => BASE_FEE + FEE_PER_DESTINATION * BigInt(count);

/** One old wallet with its state on chain. */
export interface Source {
  readonly name: string;
  readonly address: Address;
  readonly balance: bigint;
  readonly seqno: number;
  readonly active: boolean;
}

/** One part of a destination amount that one source sends. */
export interface Part {
  readonly address: Address;
  readonly amount: bigint;
}

/** One v5r1 transfer of one source, with its fee estimate and the TON that remains in the source. */
export interface Transfer {
  readonly source: Source;
  readonly parts: readonly Part[];
  readonly fee: bigint;
  readonly remains: bigint;
}

interface Draft {
  readonly source: Source;
  readonly parts: Part[];
  sent: bigint;
}

// The TON that a source can still give in one more part.
const available = ({ source, parts, sent }: Draft): bigint =>
  parts.length >= MAX_DESTINATIONS ? 0n : source.balance - RESERVE - transferFee(parts.length + 1) - sent;

/**
 * Picks the sources that pay each destination. The sources go in the order of their balances, the
 * largest first. A source pays at most 4 destinations and keeps the reserve and the fee. A destination
 * that one source cannot cover gets the rest from the next source.
 *
 * @param sources - The old wallets with their balances. A source that is not active pays nothing.
 * @param destinations - The destinations in plan order.
 * @returns One transfer for each source that pays something.
 * @throws When the sources cannot cover the plan.
 */
export const planSweep = (sources: readonly Source[], destinations: readonly Destination[]): Transfer[] => {
  const drafts: Draft[] = [...sources]
    .filter(({ active }) => active)
    .sort((a, b) => (a.balance === b.balance ? 0 : a.balance > b.balance ? -1 : 1))
    .map((source) => ({ source, parts: [], sent: 0n }));
  let index = 0;
  for (const { address, amount } of destinations) {
    let need = amount;
    while (need > 0n) {
      const draft = drafts[index];
      if (draft === undefined) {
        throw new Error(`The sources cannot cover the plan: ${need} nanoton for ${address.toString({ testOnly: true, bounceable: false })} remain uncovered`);
      }
      const free = available(draft);
      if (free <= 0n) {
        index += 1;
        continue;
      }
      const part = need < free ? need : free;
      draft.parts.push({ address, amount: part });
      draft.sent += part;
      need -= part;
    }
  }

  return drafts
    .filter(({ parts }) => parts.length > 0)
    .map(({ source, parts, sent }) => {
      const fee = transferFee(parts.length);

      return { source, parts, fee, remains: source.balance - sent - fee };
    });
};
