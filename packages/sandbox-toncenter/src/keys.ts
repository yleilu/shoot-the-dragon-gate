import { keyPairFromSeed } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import keyFile from '../test-keys.json';

/** One test player wallet in the export form of the console (`exportTestKeys` of `apps/web`). */
export interface ExportedWallet {
  readonly address: string;
  readonly secretKey: string;
}

/**
 * The fixed test keys: the 5 test player wallets in the export form of the console, in the order of
 * the player names, and the maintainer secret key. Fixed test values: they open no real account and
 * hold no real funds.
 */
export interface TestKeyExport {
  readonly wallets: readonly ExportedWallet[];
  readonly maintainerSecretKey: string;
}

/** The fixed test keys of `test-keys.json`. */
export const TEST_KEYS: TestKeyExport = keyFile;

/** The network id of TON testnet in the wallet id of wallet v5r1. */
const TESTNET_GLOBAL_ID = -3;
const SEED_BYTES = 32;

/** A wallet v5r1 on testnet with its ed25519 key pair. */
export interface TestnetWallet {
  readonly contract: WalletContractV5R1;
  readonly secretKey: Buffer;
}

/**
 * The wallet v5r1 with the testnet wallet id −3 of an ed25519 secret key, the wallet of the console and
 * of the maintainer of the backend.
 *
 * @param secretKeyHex - The ed25519 secret key as hex. Its first 32 bytes are the seed.
 */
export const testnetWalletOf = (secretKeyHex: string): TestnetWallet => {
  const { publicKey, secretKey } = keyPairFromSeed(Buffer.from(secretKeyHex, 'hex').subarray(0, SEED_BYTES));
  const contract = WalletContractV5R1.create({
    walletId: { networkGlobalId: TESTNET_GLOBAL_ID, context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 } },
    publicKey,
  });

  return { contract, secretKey };
};
