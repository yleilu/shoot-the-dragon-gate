import { describe, expect, test } from 'bun:test';
import { Address } from '@ton/core';
import { keyPairFromSecretKey } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import { PLAYER_NAMES } from '../players';
import { clearTestKeys, createTestKeys, exportTestKeys, loadTestKeys, TEST_KEYS_ITEM } from './keys';
import type { TestKeys } from './keys';
import { memoryStorage } from './test-support';

/** The keys of a storage that `loadTestKeys` can read. Fails the test for unreadable keys or no keys. */
const readableKeys = (storage: Storage): TestKeys => {
  const keys = loadTestKeys(storage);
  if (keys === null || keys === 'unreadable') {
    throw new Error(`The storage holds no readable keys: ${String(keys)}`);
  }

  return keys;
};

const rawAddresses = ({ wallets }: TestKeys): readonly string[] => wallets.map(({ address }) => address.toRawString());

interface ExportedWallet {
  readonly address: string;
  readonly secretKey: string;
}

describe('testnet test keys', () => {
  test('demo#1 keys that the console created load again with the same 5 addresses', () => {
    const storage = memoryStorage();

    const created = createTestKeys(storage);
    const loaded = readableKeys(storage);

    expect(created.wallets.map(({ name }) => name)).toEqual([...PLAYER_NAMES]);
    expect(rawAddresses(loaded)).toEqual(rawAddresses(created));
    expect(new Set(rawAddresses(created)).size).toBe(PLAYER_NAMES.length);
  });

  test('demo#1 keys of an older format in localStorage give unreadable, and the clear removes them', () => {
    const olderFormats = [
      'not json',
      JSON.stringify({ secretKeys: ['00'] }),
      JSON.stringify(['ab'.repeat(64)]),
      JSON.stringify(Array.from({ length: 5 }, () => 'ab'.repeat(32))),
      JSON.stringify(Array.from({ length: 5 }, () => 'zz'.repeat(64))),
      JSON.stringify(Array.from({ length: 5 }, () => 'ab'.repeat(64))),
    ];

    olderFormats.forEach((value) => {
      const storage = memoryStorage();
      storage.setItem(TEST_KEYS_ITEM, value);

      expect({ value, keys: loadTestKeys(storage) }).toEqual({ value, keys: 'unreadable' });
      clearTestKeys(storage);
      expect({ value, item: storage.getItem(TEST_KEYS_ITEM), keys: loadTestKeys(storage) }).toEqual({ value, item: null, keys: null });
    });
  });

  test('demo#1 a storage with no keys gives no keys, and the console creates them there', () => {
    const storage = memoryStorage();

    expect(loadTestKeys(storage)).toBeNull();
    createTestKeys(storage);
    expect(storage.getItem(TEST_KEYS_ITEM)).not.toBeNull();
  });

  test('demo#1 the export holds the 5 addresses and keys, and each address is the v5r1 address of its key', () => {
    const keys = createTestKeys(memoryStorage());

    const exported: { readonly wallets: readonly ExportedWallet[] } = JSON.parse(exportTestKeys(keys));

    expect(exported.wallets).toHaveLength(PLAYER_NAMES.length);
    exported.wallets.forEach(({ address, secretKey }, index) => {
      const { publicKey } = keyPairFromSecretKey(Buffer.from(secretKey, 'hex'));
      const wallet = WalletContractV5R1.create({
        walletId: { networkGlobalId: -3, context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 } },
        publicKey,
      });
      const parsed = Address.parseFriendly(address);

      expect({ index, raw: parsed.address.toRawString() }).toEqual({ index, raw: wallet.address.toRawString() });
      expect({ index, testOnly: parsed.isTestOnly, bounceable: parsed.isBounceable }).toEqual({ index, testOnly: true, bounceable: false });
      expect({ index, raw: wallet.address.toRawString() }).toEqual({ index, raw: rawAddresses(keys)[index] });
    });
  });

  test('demo#1 each test player wallet is wallet v5r1 with global id -3, workchain 0 and subwallet 0', () => {
    const { wallets } = createTestKeys(memoryStorage());
    const v5r1Code = WalletContractV5R1.create({ walletId: { networkGlobalId: -239 }, publicKey: Buffer.alloc(32) }).init.code;

    expect(wallets.map(({ contract }) => contract.walletId)).toEqual(
      wallets.map(() => ({ networkGlobalId: -3, context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 } })),
    );
    expect(wallets.map(({ contract }) => contract.init.code.equals(v5r1Code))).toEqual(wallets.map(() => true));
    expect(wallets.map(({ address }) => address.workChain)).toEqual(wallets.map(() => 0));
  });
});
