import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';

import { findFixedKeys } from './fixed-key-search';

// Test values in the format of `packages/sandbox-toncenter/test-keys.json`: an ed25519 secret key as
// 128 hex digits, the seed and then the public key.
const SEED = 'ab'.repeat(32);
const SECRET_KEY = `${SEED}${'cd'.repeat(32)}`;
const OTHER_SECRET_KEY = 'ef'.repeat(64);

/** A new build folder with one file `assets/index.js` that holds `text`. */
const buildWith = (text: string): { readonly dir: string; readonly file: string } => {
  const dir = mkdtempSync(join(tmpdir(), 'fixed-key-search-'));
  mkdirSync(join(dir, 'assets'));
  const file = join(dir, 'assets', 'index.js');
  writeFileSync(file, text);

  return { dir, file };
};

describe('fixed key search', () => {
  test('demo#9 the search finds a fixed test key in a file of the build', () => {
    const { dir, file } = buildWith(`const keys = ["${SECRET_KEY}"];`);

    expect(findFixedKeys(dir, [OTHER_SECRET_KEY, SECRET_KEY])).toEqual([file]);
  });

  test('demo#9 the search finds the seed of a fixed test key with no public key after it', () => {
    const { dir, file } = buildWith(`const seed = "${SEED.toUpperCase()}";`);

    expect(findFixedKeys(dir, [SECRET_KEY])).toEqual([file]);
  });

  test('demo#9 the search finds nothing in a build with no fixed test key', () => {
    const { dir } = buildWith('const keys = null;');

    expect(findFixedKeys(dir, [OTHER_SECRET_KEY, SECRET_KEY])).toEqual([]);
  });

  test('demo#9 a build folder that does not exist fails the search', () => {
    expect(() => findFixedKeys(join(tmpdir(), 'fixed-key-search-missing'), [SECRET_KEY])).toThrow('no build folder');
  });
});
