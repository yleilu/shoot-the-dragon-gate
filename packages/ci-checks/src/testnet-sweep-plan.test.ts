import { describe, expect, test } from 'bun:test';
import { Address, toNano } from '@ton/core';

import { MAX_DESTINATIONS, RESERVE, planSweep, transferFee } from './testnet-sweep-plan';
import type { Source, Transfer } from './testnet-sweep-plan';

const addressOf = (n: number): Address => new Address(0, Buffer.alloc(32, n));
const source = (n: number, ton: string, active = true): Source => ({
  name: `source ${n}`,
  address: addressOf(n),
  balance: toNano(ton),
  seqno: n,
  active,
});
const destination = (n: number, ton: string) => ({ address: addressOf(100 + n), amount: toNano(ton) });

const sentTo = (transfers: readonly Transfer[], address: Address): bigint =>
  transfers.flatMap(({ parts }) => parts).reduce((sum, part) => (part.address.equals(address) ? sum + part.amount : sum), 0n);

describe('testnet sweep plan', () => {
  test('planSweep pays each destination its full amount and keeps the reserve and the fee in each source', () => {
    const sources = [source(1, '3.4'), source(2, '1.5'), source(3, '0.76')];
    const destinations = [destination(1, '3'), destination(2, '1'), destination(3, '1')];

    const transfers = planSweep(sources, destinations);

    for (const { address, amount } of destinations) {
      expect(sentTo(transfers, address)).toBe(amount);
    }
    for (const { source: from, parts, fee, remains } of transfers) {
      const sent = parts.reduce((sum, { amount }) => sum + amount, 0n);
      expect(fee).toBe(transferFee(parts.length));
      expect(remains).toBe(from.balance - sent - fee);
      expect(remains >= RESERVE).toBe(true);
    }
  });

  test('planSweep takes all that a source can give except the reserve and the fee', () => {
    const one = source(1, '1');
    const [transfer] = planSweep([one], [destination(1, '0.5')]);
    const limit = one.balance - RESERVE - transferFee(1);

    expect(transfer?.remains).toBe(one.balance - toNano('0.5') - transferFee(1));
    expect(() => planSweep([one], [{ address: addressOf(101), amount: limit }])).not.toThrow();
    expect(() => planSweep([one], [{ address: addressOf(101), amount: limit + 1n }])).toThrow('cannot cover');
  });

  test('planSweep throws when the sources cannot cover the plan', () => {
    expect(() => planSweep([source(1, '1'), source(2, '0.5')], [destination(1, '2')])).toThrow('cannot cover');
  });

  test('planSweep uses no source that is not active or that holds no more than the reserve', () => {
    const transfers = planSweep([source(1, '5', false), source(2, '0.01'), source(3, '2')], [destination(1, '1')]);

    expect(transfers.map(({ source: from }) => from.name)).toEqual(['source 3']);
    expect(() => planSweep([source(1, '5', false)], [destination(1, '1')])).toThrow('cannot cover');
  });

  test('planSweep puts at most 4 destinations in one transfer', () => {
    const destinations = [1, 2, 3, 4, 5, 6].map((n) => destination(n, '0.1'));

    const transfers = planSweep([source(1, '10'), source(2, '10')], destinations);

    expect(MAX_DESTINATIONS).toBe(4);
    expect(transfers.map(({ parts }) => parts.length)).toEqual([4, 2]);
  });

  test('planSweep starts with the largest balance and splits a destination over two sources when one cannot cover it', () => {
    const transfers = planSweep([source(1, '1.5'), source(2, '3.4')], [destination(1, '4')]);

    expect(transfers.map(({ source: from }) => from.name)).toEqual(['source 2', 'source 1']);
    expect(sentTo(transfers, addressOf(101))).toBe(toNano('4'));
  });
});
