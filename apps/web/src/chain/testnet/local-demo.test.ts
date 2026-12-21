import { describe, expect, test } from 'bun:test';
import { Address } from '@ton/core';
import fixedKeyFile from '../../../../../packages/sandbox-toncenter/test-keys.json';
import type { TestnetTestChain } from './test-support';
import { memoryStorage, startTestnetChain } from './test-support';

// The local demo of demo.md (*Local demo*, *Wallets*, *Status bar*): testnet mode with the fixed test
// keys of the sandbox toncenter adapter.

const LOCAL_DEMO = { fixedKeys: fixedKeyFile.wallets.map(({ secretKey }) => secretKey) };
const FIXED_ADDRESSES = fixedKeyFile.wallets.map(({ address }) => Address.parse(address).toRawString());

const walletAddresses = ({ chain }: TestnetTestChain): readonly string[] => chain.snapshot().players.map(({ address }) => address);

const clearKeys = ({ chain }: TestnetTestChain): void => {
  if (chain.testKeys === null) {
    throw new Error('Testnet mode has no test keys');
  }
  chain.testKeys.clear();
};

describe('testnet chain connection, local demo', () => {
  test('demo#9 in the local demo, an empty storage gets the fixed test keys, so the wallets are the funded wallets of the sandbox chain', async () => {
    const testnet = await startTestnetChain({ localDemo: LOCAL_DEMO });

    expect(walletAddresses(testnet)).toEqual(FIXED_ADDRESSES);
    expect(JSON.parse(testnet.storage.getItem('stdg.testKeys') ?? 'null')).toEqual(LOCAL_DEMO.fixedKeys);
  });

  test('demo#9 outside the local demo, an empty storage gets 5 new keys, not the fixed test keys', async () => {
    const testnet = await startTestnetChain();

    expect(walletAddresses(testnet)).toHaveLength(FIXED_ADDRESSES.length);
    expect(walletAddresses(testnet).filter((address) => FIXED_ADDRESSES.includes(address))).toEqual([]);
  });

  test('demo#9 in the local demo, after a clear of the keys the next start gets the fixed test keys again', async () => {
    const storage = memoryStorage();
    const first = await startTestnetChain({ storage, localDemo: LOCAL_DEMO });

    clearKeys(first);
    const second = await startTestnetChain({ storage, localDemo: LOCAL_DEMO });

    expect(walletAddresses(second)).toEqual(FIXED_ADDRESSES);
  });

  test('demo#9 in the local demo, keys that the storage already holds stay', async () => {
    const storage = memoryStorage();
    const earlier = await startTestnetChain({ storage });

    const testnet = await startTestnetChain({ storage, localDemo: LOCAL_DEMO });

    expect(walletAddresses(testnet)).toEqual(walletAddresses(earlier));
  });

  test('demo#9 the local demo names the chain "local sandbox"', async () => {
    const testnet = await startTestnetChain({ localDemo: LOCAL_DEMO });

    expect(testnet.chain.chainName).toBe('local sandbox');
  });

  test('demo#9 testnet mode outside the local demo gives no chain name', async () => {
    const testnet = await startTestnetChain();

    expect(testnet.chain.chainName).toBeNull();
  });
});
