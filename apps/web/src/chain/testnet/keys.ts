import type { Address } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import { PLAYER_NAMES } from '../players';

/** The `localStorage` item of the keys of the test player wallets (`demo.md` *Wallets*). */
export const TEST_KEYS_ITEM = 'stdg.testKeys';

/** The network id of TON testnet in the wallet id of wallet v5r1. */
const TESTNET_GLOBAL_ID = -3;
const SEED_BYTES = 32;
const SECRET_KEY_HEX = /^[0-9a-f]{128}$/;

/** One test player wallet of testnet mode: a wallet v5r1 with its ed25519 key pair. */
export interface TestWallet {
  readonly name: string;
  readonly secretKey: Buffer;
  readonly contract: WalletContractV5R1;
  readonly address: Address;
}

/** The 5 test player wallets, in the order of the player names. */
export interface TestKeys {
  readonly wallets: readonly TestWallet[];
}

/** The wallet v5r1 of a public key on testnet. */
const walletOf = (publicKey: Buffer): WalletContractV5R1 =>
  WalletContractV5R1.create({
    walletId: { networkGlobalId: TESTNET_GLOBAL_ID, context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 } },
    publicKey,
  });

// The test wallet of a secret key, or null when the secret key is not a valid ed25519 secret key:
// its second half must be the public key of its seed.
const testWalletOf = (name: string, secretKey: Buffer): TestWallet | null => {
  const pair = keyPairFromSeed(secretKey.subarray(0, SEED_BYTES));
  if (!pair.publicKey.equals(secretKey.subarray(SEED_BYTES))) {
    return null;
  }
  const contract = walletOf(pair.publicKey);

  return { name, secretKey: pair.secretKey, contract, address: contract.address };
};

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * Reads the keys of the 5 test player wallets from the storage. The item holds a JSON list of 5
 * ed25519 secret keys as hex.
 *
 * @param storage - The storage of the browser.
 * @returns The keys, `'unreadable'` for an item of a different format, or `null` when the storage holds no keys.
 */
export const loadTestKeys = (storage: Storage): TestKeys | 'unreadable' | null => {
  const text = storage.getItem(TEST_KEYS_ITEM);
  if (text === null) {
    return null;
  }
  const value = parse(text);
  if (!Array.isArray(value) || value.length !== PLAYER_NAMES.length) {
    return 'unreadable';
  }
  const wallets = PLAYER_NAMES.map((name, index) => {
    const hex: unknown = value[index];

    return typeof hex === 'string' && SECRET_KEY_HEX.test(hex) ? testWalletOf(name, Buffer.from(hex, 'hex')) : null;
  });

  return wallets.every((wallet) => wallet !== null) ? { wallets } : 'unreadable';
};

/**
 * Creates 5 new test player wallets and writes their keys to the storage.
 *
 * @param storage - The storage of the browser.
 * @returns The new keys.
 */
export const createTestKeys = (storage: Storage): TestKeys => {
  const wallets = PLAYER_NAMES.map((name) => {
    const { secretKey } = keyPairFromSeed(Buffer.from(crypto.getRandomValues(new Uint8Array(SEED_BYTES))));
    const wallet = testWalletOf(name, secretKey);
    if (wallet === null) {
      throw new Error('A new key pair failed its own check');
    }

    return wallet;
  });
  storage.setItem(TEST_KEYS_ITEM, JSON.stringify(wallets.map(({ secretKey }) => secretKey.toString('hex'))));

  return { wallets };
};

/**
 * Writes the fixed test keys of the local demo to the storage (`demo.md` *Wallets*).
 *
 * @param storage - The storage of the browser.
 * @param secretKeys - The 5 ed25519 secret keys as hex, in the order of the player names.
 * @returns The keys as `loadTestKeys` reads them from the storage.
 */
export const storeFixedTestKeys = (storage: Storage, secretKeys: readonly string[]): TestKeys | 'unreadable' => {
  storage.setItem(TEST_KEYS_ITEM, JSON.stringify(secretKeys));

  return loadTestKeys(storage) ?? 'unreadable';
};

/**
 * Removes the keys of the test player wallets from the storage.
 *
 * @param storage - The storage of the browser.
 */
export const clearTestKeys = (storage: Storage): void => {
  storage.removeItem(TEST_KEYS_ITEM);
};

/**
 * The friendly form of a test wallet address: testnet, non-bounceable, as a wallet app sends TON to it.
 *
 * @param address - The address of the wallet.
 */
export const friendlyAddress = (address: Address): string => address.toString({ testOnly: true, bounceable: false });

/**
 * The export of the keys: JSON with the friendly address and the secret key of each wallet, in the
 * order of the player names.
 *
 * @param keys - The keys of the test player wallets.
 */
export const exportTestKeys = ({ wallets }: TestKeys): string =>
  JSON.stringify(
    { wallets: wallets.map(({ address, secretKey }) => ({ address: friendlyAddress(address), secretKey: secretKey.toString('hex') })) },
    null,
    2,
  );
