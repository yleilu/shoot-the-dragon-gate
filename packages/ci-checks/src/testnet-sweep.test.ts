import { describe, expect, test } from 'bun:test';
import { Address, Cell, toNano } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';

import { checkSentLog } from './testnet-sweep-log';
import type { SentEntry } from './testnet-sweep-log';
import { oldWallet } from './testnet-sweep-keys';
import type { OldKey } from './testnet-sweep-keys';
import { planSweep } from './testnet-sweep-plan';
import type { Toncenter, WalletState } from './testnet-sweep-toncenter';
import { formatPlan, parseArgs, readSources, sendTransfers, SEQNO_LIMIT_MS } from './testnet-sweep';

const keyOf = (n: number, name: string): OldKey => ({ name, ...keyPairFromSeed(Buffer.alloc(32, n)) });
const KEYS = [keyOf(1, 'maintainer'), keyOf(2, 'player 1')];
const addressOf = (n: number): Address => new Address(0, Buffer.alloc(32, 100 + n));
const friendly = (address: Address): string => address.toString({ testOnly: true, bounceable: false });

// A fake chain: each wallet has a state, and a sent BOC raises the seqno of its wallet after
// `delayOf(wallet)` reads. A delay of Infinity is a transfer that never lands.
const fakeChain = (states: Map<string, WalletState>, delayOf: (wallet: Address) => number = () => 1) => {
  const sent: Cell[] = [];
  const pending = new Map<string, number>();
  let now = 0;
  const toncenter: Toncenter = {
    walletState: async (address) => {
      const key = address.toRawString();
      const left = pending.get(key);
      const state = states.get(key) ?? { balance: 0n, seqno: 0, active: false };
      if (left === 0) {
        pending.delete(key);
        states.set(key, { ...state, seqno: state.seqno + 1 });
      } else if (left !== undefined) {
        pending.set(key, left - 1);
      }

      return states.get(key) ?? state;
    },
    sendBoc: async (boc) => {
      sent.push(boc);
      const dest = boc.beginParse().skip(2 + 2).loadAddress();
      pending.set(dest.toRawString(), delayOf(dest));
    },
  };
  const clock = { now: () => now, wait: async (ms: number) => void (now += ms) };

  return { sent, toncenter, clock };
};

const statesOf = (balances: readonly string[]): Map<string, WalletState> =>
  new Map(KEYS.map(({ publicKey }, index) => [oldWallet(publicKey).address.toRawString(), { balance: toNano(balances[index] ?? '0'), seqno: 5, active: true }]));

describe('testnet sweep', () => {
  test('parseArgs reads --env, --plan, --players and --send, and the default is a dry run', () => {
    expect(parseArgs(['--env', 'a/.env', '--plan', 'p.local.json'])).toEqual({ env: 'a/.env', plan: 'p.local.json', send: false });
    expect(parseArgs(['--env', 'e', '--plan', 'p', '--players', 'x.json', '--send'])).toEqual({ env: 'e', plan: 'p', players: 'x.json', send: true });
  });

  test('parseArgs throws a usage text for a missing --env or --plan, and for an unknown option', () => {
    expect(() => parseArgs(['--plan', 'p'])).toThrow('Usage');
    expect(() => parseArgs(['--env', 'e'])).toThrow('Usage');
    expect(() => parseArgs(['--env', 'e', '--plan', 'p', '--broadcast'])).toThrow('Usage');
  });

  test('readSources reads the state of the old wallet of each key', async () => {
    const { toncenter } = fakeChain(statesOf(['3.4', '1.5']));

    const sources = await readSources(KEYS, toncenter);

    expect(sources.map(({ name, address, balance }) => [name, friendly(address), balance])).toEqual([
      ['maintainer', friendly(oldWallet(KEYS[0]!.publicKey).address), toNano('3.4')],
      ['player 1', friendly(oldWallet(KEYS[1]!.publicKey).address), toNano('1.5')],
    ]);
  });

  test('formatPlan prints each source, destination and amount, the fees and the rest, and no key', async () => {
    const { toncenter } = fakeChain(statesOf(['3.4', '1.5']));
    const transfers = planSweep(await readSources(KEYS, toncenter), [{ address: addressOf(1), amount: toNano('3') }]);

    const text = formatPlan(transfers);

    expect(text).toContain(friendly(oldWallet(KEYS[0]!.publicKey).address));
    expect(text).toContain(friendly(addressOf(1)));
    expect(text).toContain('3 TON');
    expect(text).toContain('fee');
    expect(text).toContain('remains');
    for (const { publicKey, secretKey } of KEYS) {
      expect(text).not.toContain(publicKey.toString('hex'));
      expect(text).not.toContain(secretKey.toString('hex').slice(0, 64));
    }
  });

  test('sendTransfers sends each transfer with the source seqno and waits for the seqno to increase', async () => {
    const chain = fakeChain(statesOf(['3.4', '1.5']));
    const transfers = planSweep(await readSources(KEYS, chain.toncenter), [{ address: addressOf(1), amount: toNano('4') }]);

    await sendTransfers(transfers, KEYS, chain.toncenter, chain.clock, () => {});

    expect(chain.sent).toHaveLength(2);
    for (const { source } of transfers) {
      expect((await chain.toncenter.walletState(source.address)).seqno).toBe(6);
    }
  });

  test('sendTransfers throws when a seqno does not increase within the time limit, and sends no later transfer', async () => {
    const chain = fakeChain(statesOf(['3.4', '1.5']), () => Number.POSITIVE_INFINITY);
    const transfers = planSweep(await readSources(KEYS, chain.toncenter), [{ address: addressOf(1), amount: toNano('4') }]);

    await expect(sendTransfers(transfers, KEYS, chain.toncenter, chain.clock, () => {})).rejects.toThrow('seqno');
    expect(chain.sent).toHaveLength(1);
    expect(chain.clock.now() >= SEQNO_LIMIT_MS).toBe(true);
  });

  test('sendTransfers records each transfer in the sent log before its send', async () => {
    const chain = fakeChain(statesOf(['3.4', '1.5']));
    const transfers = planSweep(await readSources(KEYS, chain.toncenter), [{ address: addressOf(1), amount: toNano('3') }]);
    const log: Array<{ readonly entry: SentEntry; readonly sentBefore: number }> = [];

    await sendTransfers(transfers, KEYS, chain.toncenter, chain.clock, (entry) => log.push({ entry, sentBefore: chain.sent.length }));

    expect(log).toEqual([
      {
        entry: { source: friendly(oldWallet(KEYS[0]!.publicKey).address), seqno: 5, validUntil: 60, destinations: [{ address: friendly(addressOf(1)), amountTon: '3' }] },
        sentBefore: 0,
      },
    ]);
  });

  test('a re-run after a partial send refuses to send, and names the paid destination', async () => {
    const first = oldWallet(KEYS[0]!.publicKey).address;
    const chain = fakeChain(statesOf(['3.4', '1.5']), (wallet) => (wallet.equals(first) ? 1 : Number.POSITIVE_INFINITY));
    const destinations = [{ address: addressOf(1), amount: toNano('3') }, { address: addressOf(2), amount: toNano('1') }];
    const transfers = planSweep(await readSources(KEYS, chain.toncenter), destinations);
    const log: SentEntry[] = [];
    await expect(sendTransfers(transfers, KEYS, chain.toncenter, chain.clock, (entry) => log.push(entry))).rejects.toThrow('seqno');

    const check = checkSentLog(log, await readSources(KEYS, chain.toncenter), destinations, chain.clock.now());

    expect(check.blocked).toBe(true);
    expect(check.note).toContain(friendly(addressOf(1)));
  });

  test('a re-run after a send that did not land is allowed: the seqno is unchanged after the expiry', async () => {
    const chain = fakeChain(statesOf(['3.4', '1.5']), () => Number.POSITIVE_INFINITY);
    const destinations = [{ address: addressOf(1), amount: toNano('3') }];
    const transfers = planSweep(await readSources(KEYS, chain.toncenter), destinations);
    const log: SentEntry[] = [];
    await expect(sendTransfers(transfers, KEYS, chain.toncenter, chain.clock, (entry) => log.push(entry))).rejects.toThrow('seqno');

    const check = checkSentLog(log, await readSources(KEYS, chain.toncenter), destinations, chain.clock.now());

    expect(log).toHaveLength(1);
    expect(check.blocked).toBe(false);
  });
});
