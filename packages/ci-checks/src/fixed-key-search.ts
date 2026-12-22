import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The search of demo.md, *Acceptance criteria*: the console build for TON testnet holds no fixed test
// key. Only the console build of the local demo (`vite build --mode demo`) holds them.

const FIXED_KEYS_FILE = 'packages/sandbox-toncenter/test-keys.json';
const TESTNET_BUILD = 'apps/web/dist';
// The first 32 bytes of an ed25519 secret key are its seed. The seed alone gives the whole key.
const SEED_HEX_DIGITS = 64;

interface FixedKeyFile {
  readonly wallets: readonly { readonly secretKey: string }[];
  readonly maintainerSecretKey: string;
}

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    return entry.isDirectory() ? listFiles(path) : [path];
  });

/**
 * Finds the files of a build that hold a fixed test key.
 *
 * @param buildDir - The build folder. A folder that does not exist fails the search.
 * @param secretKeys - The ed25519 secret keys as hex. A file holds a key when it holds its seed, in each letter case.
 * @returns Each file below `buildDir` that holds the seed of one of the keys, sorted.
 */
export const findFixedKeys = (buildDir: string, secretKeys: readonly string[]): string[] => {
  if (!existsSync(buildDir)) {
    throw new Error(`${buildDir}: no build folder`);
  }
  const seeds = secretKeys.map((key) => key.slice(0, SEED_HEX_DIGITS).toLowerCase());

  return listFiles(buildDir)
    .filter((file) => {
      const text = readFileSync(file, 'utf8').toLowerCase();

      return seeds.some((seed) => text.includes(seed));
    })
    .sort();
};

if (import.meta.main) {
  const buildDir = process.argv[2] ?? TESTNET_BUILD;
  const { wallets, maintainerSecretKey }: FixedKeyFile = JSON.parse(readFileSync(FIXED_KEYS_FILE, 'utf8'));
  const files = findFixedKeys(buildDir, [...wallets.map(({ secretKey }) => secretKey), maintainerSecretKey]);
  for (const file of files) {
    console.log('%s: holds a fixed test key', file);
  }
  process.exit(files.length === 0 ? 0 : 1);
}
