import { Address, toNano } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';

/** One old wallet key of the old .env file. */
export interface OldKey {
  readonly name: string;
  readonly publicKey: Buffer;
  readonly secretKey: Buffer;
}

/** One destination of the sweep: an address and the amount in nanoton. */
export interface Destination {
  readonly address: Address;
  readonly amount: bigint;
}

const ENTRY = /^([0-9a-f]{64}):([0-9a-f]{128})$/;
const MAINTAINER = /^NEXT_PUBLIC_MAINTAINER=(.*)$/m;
const PLAYERS = /^NEXT_PUBLIC_CUSTODIAL_PLAYERS="([^"]*)"/m;
const SEED_BYTES = 32;

// The key of one `<public key>:<secret key>` entry. An error names the entry, never its text.
const keyOf = (name: string, text: string): OldKey => {
  const match = ENTRY.exec(text.trim().replace(/^"(.*)"$/, '$1').toLowerCase());
  if (match === null) {
    throw new Error(`The ${name} entry is not in the form <public key hex>:<secret key hex>`);
  }
  const [, publicHex = '', secretHex = ''] = match;
  const publicKey = Buffer.from(publicHex, 'hex');
  const secretKey = Buffer.from(secretHex, 'hex');
  const pair = keyPairFromSeed(secretKey.subarray(0, SEED_BYTES));
  if (!pair.secretKey.equals(secretKey) || !pair.publicKey.equals(publicKey)) {
    throw new Error(`The public key of the ${name} entry does not match its secret key`);
  }

  return { name, publicKey, secretKey };
};

/**
 * Reads the old wallet keys of the old .env file: `NEXT_PUBLIC_MAINTAINER=<pub>:<secret>`, and a quoted
 * `NEXT_PUBLIC_CUSTODIAL_PLAYERS` block with one `<pub>:<secret>` entry on each line that is not empty.
 *
 * @param envText - The text of the old .env file.
 * @returns The maintainer key, then the player keys in file order.
 */
export const readOldKeys = (envText: string): OldKey[] => {
  const maintainer = MAINTAINER.exec(envText);
  if (maintainer === null) {
    throw new Error('The env file has no NEXT_PUBLIC_MAINTAINER line');
  }
  const players = PLAYERS.exec(envText);
  if (players === null) {
    throw new Error('The env file has no quoted NEXT_PUBLIC_CUSTODIAL_PLAYERS block');
  }
  const playerLines = (players[1] ?? '').split('\n').filter((line) => line.trim() !== '');

  return [keyOf('maintainer', maintainer[1] ?? ''), ...playerLines.map((line, index) => keyOf(`player ${index + 1}`, line))];
};

/**
 * The old wallet of a public key: wallet v5r1 on workchain 0 with the default wallet id of
 * `WalletContractV5R1.create` (networkGlobalId -239).
 */
export const oldWallet = (publicKey: Buffer): WalletContractV5R1 => WalletContractV5R1.create({ workchain: 0, publicKey });

const parseObject = (text: string, what: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`The ${what} is not a JSON object`);
  }

  return value as Record<string, unknown>;
};

/**
 * Reads a destination address. A friendly address must have the testnet flag. The raw form `0:<hex>` is accepted.
 *
 * @param text - The address text.
 */
export const parseDestinationAddress = (text: unknown): Address => {
  if (typeof text !== 'string') {
    throw new Error(`The destination address ${String(text)} is not a string`);
  }
  if (Address.isRaw(text)) {
    return Address.parseRaw(text);
  }
  if (!Address.isFriendly(text)) {
    throw new Error(`The destination address ${text} is not a valid address`);
  }
  const { address, isTestOnly } = Address.parseFriendly(text);
  if (!isTestOnly) {
    throw new Error(`The destination address ${text} has no testnet flag`);
  }

  return address;
};

const parseAmount = (value: unknown, field: string): bigint => {
  const amount = typeof value === 'number' || typeof value === 'string' ? toNano(value) : 0n;
  if (amount <= 0n) {
    throw new Error(`The ${field} ${String(value)} is not an amount of TON more than 0`);
  }

  return amount;
};

/**
 * Reads only the addresses of the console key export `{ "wallets": [{ "address", "secretKey" }] }`.
 *
 * @param exportText - The text of the export.
 */
export const readPlayerAddresses = (exportText: string): Address[] => {
  const { wallets } = parseObject(exportText, 'key export');
  if (!Array.isArray(wallets)) {
    throw new Error('The key export has no wallets list');
  }

  return wallets.map((wallet: { readonly address?: unknown }) => parseDestinationAddress(wallet.address));
};

/**
 * Reads the plan `{ "destinations": [{ "address", "amountTon" }], "playerAmountTon" }`.
 *
 * @param planText - The text of the plan file.
 * @param players - The player addresses. Each one gets `playerAmountTon`.
 * @returns The plan destinations, then one destination for each player address.
 */
export const readPlan = (planText: string, players: readonly Address[]): Destination[] => {
  const { destinations = [], playerAmountTon } = parseObject(planText, 'plan');
  if (!Array.isArray(destinations)) {
    throw new Error('The destinations of the plan are not a list');
  }
  const listed = destinations.map((destination: { readonly address?: unknown; readonly amountTon?: unknown }) => ({
    address: parseDestinationAddress(destination.address),
    amount: parseAmount(destination.amountTon, 'amountTon'),
  }));
  if (players.length === 0) {
    return listed;
  }
  const amount = parseAmount(playerAmountTon, 'playerAmountTon');

  return [...listed, ...players.map((address) => ({ address, amount }))];
};
