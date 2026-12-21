import { describe, expect, test } from 'bun:test';
import { Address } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';

import { oldWallet, readOldKeys, readPlan, readPlayerAddresses } from './testnet-sweep-keys';

// Generated test keys only. No real key of a wallet is in the repo.
const pairOf = (n: number) => keyPairFromSeed(Buffer.alloc(32, n));
const entry = (n: number): string => {
  const { publicKey, secretKey } = pairOf(n);

  return `${publicKey.toString('hex')}:${secretKey.toString('hex')}`;
};

// The format of the old .env file: other variables, a commented line, the maintainer with no quotes,
// and the players in a quoted block with an empty line between two entries.
const envText = (players: readonly string[], maintainer: string = entry(1)): string =>
  [
    'NETWORK=testnet',
    '# NEXT_PUBLIC_MAINTAINER=kQBzIKRu-Tbi3HeFBMY_pZEGHv4lf4F-EQaJDqOqe6hUcYec',
    'SECRET=00ff',
    '',
    `NEXT_PUBLIC_MAINTAINER=${maintainer}`,
    '',
    'NEXT_PUBLIC_CUSTODIAL_PLAYERS="',
    players.join('\n\n'),
    '"',
    '',
  ].join('\n');

const v5r1 = (n: number, networkGlobalId: number): Address =>
  WalletContractV5R1.create({
    walletId: { networkGlobalId, context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 } },
    publicKey: pairOf(n).publicKey,
  }).address;

const friendly = (address: Address): string => address.toString({ testOnly: true, bounceable: false });

describe('testnet sweep keys', () => {
  test('readOldKeys reads the maintainer and each player of the old env format, in file order', () => {
    const keys = readOldKeys(envText([entry(2), entry(3), entry(4)]));

    expect(keys.map(({ name }) => name)).toEqual(['maintainer', 'player 1', 'player 2', 'player 3']);
    expect(keys.map(({ secretKey }) => secretKey.toString('hex'))).toEqual(
      [1, 2, 3, 4].map((n) => pairOf(n).secretKey.toString('hex')),
    );
  });

  test('readOldKeys accepts a quoted maintainer value', () => {
    const [maintainer] = readOldKeys(envText([entry(2)], `"${entry(1)}"`));

    expect(maintainer?.publicKey.equals(pairOf(1).publicKey)).toBe(true);
  });

  test('readOldKeys throws when a public key does not match its secret key, and the message holds no key', () => {
    const wrong = `${pairOf(9).publicKey.toString('hex')}:${pairOf(2).secretKey.toString('hex')}`;
    const run = (): unknown => readOldKeys(envText([wrong]));

    expect(run).toThrow('player 1');
    try {
      run();
    } catch (error) {
      expect(String(error)).not.toMatch(/[0-9a-f]{64}/);
    }
  });

  test('readOldKeys throws when the env file has no maintainer or no players block', () => {
    expect(() => readOldKeys('NEXT_PUBLIC_CUSTODIAL_PLAYERS="\n"\n')).toThrow('NEXT_PUBLIC_MAINTAINER');
    expect(() => readOldKeys(`NEXT_PUBLIC_MAINTAINER=${entry(1)}\n`)).toThrow('NEXT_PUBLIC_CUSTODIAL_PLAYERS');
  });

  test('oldWallet gives the v5r1 address with the default wallet id -239, not the testnet id -3', () => {
    const { publicKey } = pairOf(5);

    expect(oldWallet(publicKey).address.equals(v5r1(5, -239))).toBe(true);
    expect(oldWallet(publicKey).address.equals(v5r1(5, -3))).toBe(false);
  });

  test('readPlayerAddresses reads only the addresses of the console key export', () => {
    const exportText = JSON.stringify({
      wallets: [6, 7].map((n) => ({ address: friendly(v5r1(n, -3)), secretKey: pairOf(n).secretKey.toString('hex') })),
    });

    expect(readPlayerAddresses(exportText).map(friendly)).toEqual([friendly(v5r1(6, -3)), friendly(v5r1(7, -3))]);
  });

  test('readPlan gives the plan destinations, then one destination for each player address', () => {
    const plan = JSON.stringify({ destinations: [{ address: friendly(v5r1(6, -3)), amountTon: 3 }], playerAmountTon: '1.5' });
    const players = [v5r1(7, -3)];

    expect(readPlan(plan, players).map(({ address, amount }) => [friendly(address), amount])).toEqual([
      [friendly(v5r1(6, -3)), 3_000_000_000n],
      [friendly(v5r1(7, -3)), 1_500_000_000n],
    ]);
  });

  test('readPlan throws for an address that is not valid', () => {
    const plan = JSON.stringify({ destinations: [{ address: 'not-an-address', amountTon: 1 }] });

    expect(() => readPlan(plan, [])).toThrow('not-an-address');
  });

  test('readPlan throws for a friendly address with no testnet flag, and accepts the raw form', () => {
    const address = v5r1(6, -3);
    const plan = (text: string): string => JSON.stringify({ destinations: [{ address: text, amountTon: 1 }] });

    expect(() => readPlan(plan(address.toString({ testOnly: false })), [])).toThrow('testnet');
    expect(readPlan(plan(address.toRawString()), [])).toHaveLength(1);
  });

  test('readPlan throws for an amount that is not more than 0, and for players with no playerAmountTon', () => {
    const address = friendly(v5r1(6, -3));

    expect(() => readPlan(JSON.stringify({ destinations: [{ address, amountTon: 0 }] }), [])).toThrow('amountTon');
    expect(() => readPlan(JSON.stringify({ destinations: [] }), [v5r1(7, -3)])).toThrow('playerAmountTon');
  });
});
