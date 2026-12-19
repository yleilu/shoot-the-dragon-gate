import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { abiHash, checkVersion, computeHashes } from './version-check';
import type { VersionFile } from './version-check';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const fixtures = fileURLToPath(new URL('../fixtures/version', import.meta.url));

// A fixture folder holds the base ABI of GameLobby, plus one GameTable ABI file for each change.
const hashesWith = (tableFile: string): Record<string, string> =>
  computeHashes({
    GameLobby: JSON.parse(readFileSync(`${fixtures}/base/GameLobby.json`, 'utf8')),
    GameTable: JSON.parse(readFileSync(`${fixtures}/${tableFile}`, 'utf8'))
  });

const base = hashesWith('base/GameTable.json');
const previous: VersionFile = { version: '0.1.0', hashes: base };
const file = (version: string, hashes: Record<string, string>): VersionFile => ({ version, hashes });

describe('version check', () => {
  test('versioning#1 the version in version.json matches MAJOR.MINOR.PATCH', () => {
    const stored = JSON.parse(readFileSync(`${root}/version.json`, 'utf8')) as VersionFile;
    expect(stored.version).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+$/);
  });

  test('versioning#1 a version that does not match MAJOR.MINOR.PATCH fails', () => {
    expect(checkVersion(file('0.1', base), base, null)).toEqual(['Version 0.1 does not match MAJOR.MINOR.PATCH']);
    expect(checkVersion(file('0.1.0', base), base, null)).toEqual([]);
  });

  test('versioning#1 the version check never writes version.json', () => {
    const path = `${root}/version.json`;
    const bytes = readFileSync(path);
    const mtime = statSync(path).mtimeMs;
    const result = Bun.spawnSync(['bun', 'run', 'packages/ci-checks/src/version-check.ts', `${fixtures}/changed`], { cwd: root });
    // The changed ABI differs from the stored hashes, so the check ran and failed.
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain('differs from the hash in version.json');
    expect(readFileSync(path).equals(bytes)).toBe(true);
    expect(statSync(path).mtimeMs).toBe(mtime);
  });

  test('versioning#2 versioning#4 a changed ABI hash of GameTable with no MAJOR or MINOR increase fails', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(changed.GameTable).not.toBe(base.GameTable);
    expect(checkVersion(file('0.1.1', changed), changed, previous)).toEqual([
      'The hash GameTable changed and neither MAJOR nor MINOR increased'
    ]);
  });

  test('versioning#2 versioning#4 a changed backend API hash with no MAJOR or MINOR increase fails', () => {
    const before = file('0.1.0', { ...base, backendApi: 'aa' });
    const after = { ...base, backendApi: 'bb' };
    expect(checkVersion(file('0.1.1', after), after, before)).toEqual([
      'The hash backendApi changed and neither MAJOR nor MINOR increased'
    ]);
  });

  test('versioning#4 a changed ABI hash with a MINOR increase passes', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(checkVersion(file('0.2.0', changed), changed, previous)).toEqual([]);
  });

  test('versioning#4 a changed ABI hash with a MAJOR increase and MINOR 0 passes', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    const before = file('0.3.2', base);
    expect(checkVersion(file('1.0.0', changed), changed, before)).toEqual([]);
  });

  test('versioning#4 a hash key that only one of the two files holds counts as a changed hash', () => {
    const added = { ...base, backendApi: 'aa' };
    expect(checkVersion(file('0.1.1', added), added, previous)).toEqual([
      'The hash backendApi changed and neither MAJOR nor MINOR increased'
    ]);
    expect(checkVersion(file('0.2.0', added), added, previous)).toEqual([]);
  });

  test('versioning#4 versioning#2 with no previous file only a hash mismatch can fail', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(checkVersion(file('0.1.0', changed), changed, null)).toEqual([]);
  });

  describe('versioning#3 the upkeep layout', () => {
    for (const [name, fixture] of [
      ['Timeout', 'GameTable-timeout-changed.json'],
      ['the upkeep getter', 'GameTable-upkeep-getter-changed.json'],
      ['the upkeep event', 'GameTable-upkeep-event-changed.json'],
      ['the name of get_version of GameTable', 'GameTable-version-renamed.json'],
      ['the return type of get_version of GameTable', 'GameTable-version-return-changed.json']
    ] as const) {
      test(`versioning#3 a changed ${name} with a MINOR increase fails`, () => {
        const changed = hashesWith(fixture);
        expect(changed.upkeep).not.toBe(base.upkeep);
        expect(checkVersion(file('0.2.0', changed), changed, previous)).toEqual([
          'The hash upkeep of the upkeep interface changed'
        ]);
      });
    }

    test('versioning#3 a changed ABI with an unchanged upkeep layout keeps the upkeep hash', () => {
      expect(hashesWith('GameTable-extra-getter.json').upkeep).toBe(base.upkeep);
    });
  });

  test('versioning#4 a computed hash that differs from the stored hash fails', () => {
    const stored = file('0.1.0', { ...base, GameTable: 'stale' });
    expect(checkVersion(stored, base, null)).toEqual(['The computed hash GameTable differs from the hash in version.json']);
    expect(checkVersion(file('0.1.0', base), base, null)).toEqual([]);
  });

  test('versioning#4 the ABI hash does not depend on the order of the keys', () => {
    expect(abiHash({ a: 1, b: { c: 2, d: 3 } })).toBe(abiHash({ b: { d: 3, c: 2 }, a: 1 }));
    expect(abiHash({ a: 1 })).not.toBe(abiHash({ a: 2 }));
  });
});
