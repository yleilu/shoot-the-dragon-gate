import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { abiHash, backendApiHash, checkVersion, computeHashes, upkeepLayout } from './version-check';
import type { VersionAbi, VersionFile } from './version-check';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const fixtures = fileURLToPath(new URL('../fixtures/version', import.meta.url));
const schemaText = readFileSync(`${root}/packages/backend-api/schema.json`, 'utf8');

// A fixture folder holds the base ABI of GameLobby, plus one GameTable ABI file for each change.
const hashesWith = (tableFile: string): Record<string, string> =>
  computeHashes(
    {
      GameLobby: JSON.parse(readFileSync(`${fixtures}/base/GameLobby.json`, 'utf8')),
      GameTable: JSON.parse(readFileSync(`${fixtures}/${tableFile}`, 'utf8'))
    },
    schemaText
  );

const base = hashesWith('base/GameTable.json');
const previous: VersionFile = { version: '0.1.0', hashes: base };
const file = (version: string, hashes: Record<string, string>): VersionFile => ({ version, hashes });
// The tests below run the check as on a repo with the release tag v0.1.0.
const RELEASED = true;

describe('version check', () => {
  test('versioning#1 the version in version.json matches MAJOR.MINOR.PATCH', () => {
    const stored = JSON.parse(readFileSync(`${root}/version.json`, 'utf8')) as VersionFile;
    expect(stored.version).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+$/);
  });

  test('versioning#1 a version that does not match MAJOR.MINOR.PATCH fails', () => {
    expect(checkVersion(file('0.1', base), base, null, RELEASED)).toEqual(['Version 0.1 does not match MAJOR.MINOR.PATCH']);
    expect(checkVersion(file('0.1.0', base), base, null, RELEASED)).toEqual([]);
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

  test('versioning#4 version-check --print prints each computed hash as JSON, exits 0 and leaves version.json unchanged', () => {
    const path = `${root}/version.json`;
    const bytes = readFileSync(path);
    const result = Bun.spawnSync(['bun', 'run', 'packages/ci-checks/src/version-check.ts', '--print', `${fixtures}/changed`], { cwd: root });
    const expected = computeHashes(
      {
        GameLobby: JSON.parse(readFileSync(`${fixtures}/changed/GameLobby.json`, 'utf8')),
        GameTable: JSON.parse(readFileSync(`${fixtures}/changed/GameTable.json`, 'utf8'))
      },
      schemaText
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout.toString())).toEqual(expected);
    expect(Object.keys(expected).sort()).toEqual(['GameLobby', 'GameTable', 'backend', 'upkeep']);
    expect(readFileSync(path).equals(bytes)).toBe(true);
  });

  test('versioning#2 versioning#4 with the release tag v0.1.0 a changed ABI hash of GameTable with no MAJOR or MINOR increase fails', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(changed.GameTable).not.toBe(base.GameTable);
    expect(checkVersion(file('0.1.1', changed), changed, previous, RELEASED)).toEqual([
      'The hash GameTable changed and neither MAJOR nor MINOR increased'
    ]);
  });

  test('versioning#4 a fixture with the tag v0.1.0 in which the backend API hash changes and neither MAJOR nor MINOR increases fails the check', () => {
    const changedSchema = schemaText.replace('"FeePricesMessage"', '"FeePricesMessageX"');
    expect(changedSchema).not.toBe(schemaText);
    const changed = { ...base, backend: backendApiHash(changedSchema) };
    expect(changed.backend).not.toBe(base.backend);
    expect(checkVersion(file('0.1.1', changed), changed, previous, RELEASED)).toEqual([
      'The hash backend changed and neither MAJOR nor MINOR increased'
    ]);
    expect(checkVersion(file('0.2.0', changed), changed, previous, RELEASED)).toEqual([]);
  });

  test('versioning#4 a fixture with no release tag in which version.json stores a wrong backend hash fails the check', () => {
    const stored = file('0.1.0', { ...base, backend: 'stale' });
    expect(checkVersion(stored, base, previous, false)).toEqual(['The computed hash backend differs from the hash in version.json']);
    expect(checkVersion(file('0.1.0', base), base, previous, false)).toEqual([]);
  });

  test('versioning#4 the backend hash does not change when only the white space or the key order of the schema changes', () => {
    const value = JSON.parse(schemaText) as Record<string, unknown>;
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(value).reverse()), null, '\t');
    expect(reordered).not.toBe(schemaText);
    expect(backendApiHash(reordered)).toBe(backendApiHash(schemaText));
    expect(backendApiHash(schemaText.replace('"FeePricesMessage"', '"FeePricesMessageX"'))).not.toBe(backendApiHash(schemaText));
  });

  test('versioning#4 with the release tag v0.1.0 a changed ABI hash with a MINOR increase passes', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(checkVersion(file('0.2.0', changed), changed, previous, RELEASED)).toEqual([]);
  });

  test('versioning#4 with the release tag v0.1.0 a changed ABI hash with a MAJOR increase and MINOR 0 passes', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    const before = file('0.3.2', base);
    expect(checkVersion(file('1.0.0', changed), changed, before, RELEASED)).toEqual([]);
  });

  test('versioning#4 a hash key that only one of the two files holds counts as a changed hash', () => {
    const added = { ...base, backend: 'aa' };
    expect(checkVersion(file('0.1.1', added), added, previous, RELEASED)).toEqual([
      'The hash backend changed and neither MAJOR nor MINOR increased'
    ]);
    expect(checkVersion(file('0.2.0', added), added, previous, RELEASED)).toEqual([]);
  });

  test('versioning#4 versioning#2 with no previous file only a hash mismatch can fail', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(checkVersion(file('0.1.0', changed), changed, null, RELEASED)).toEqual([]);
  });

  describe('versioning#3 the upkeep layout', () => {
    for (const [name, fixture] of [
      ['Timeout', 'GameTable-timeout-changed.json'],
      ['the upkeep getter', 'GameTable-upkeep-getter-changed.json'],
      ['the upkeep event', 'GameTable-upkeep-event-changed.json'],
      ['the name of get_version of GameTable', 'GameTable-version-renamed.json'],
      ['the return type of get_version of GameTable', 'GameTable-version-return-changed.json']
    ] as const) {
      test(`versioning#3 with the release tag v0.1.0 a changed ${name} with a MINOR increase fails`, () => {
        const changed = hashesWith(fixture);
        expect(changed.upkeep).not.toBe(base.upkeep);
        expect(checkVersion(file('0.2.0', changed), changed, previous, RELEASED)).toEqual([
          'The hash upkeep of the upkeep interface changed'
        ]);
      });
    }

    test('versioning#3 a changed ABI with an unchanged upkeep layout keeps the upkeep hash', () => {
      expect(hashesWith('GameTable-extra-getter.json').upkeep).toBe(base.upkeep);
    });
  });

  describe('versioning#3 the upkeep layout writes each type form in full', () => {
    // UpkeepState holds one field of each type form that refers to a different type by index.
    const abi = {
      unique_types: [
        { kind: 'uintN', n: 64 },
        { kind: 'int' },
        { kind: 'tensor', items_ty_idx: [1, 1, 1] },
        { kind: 'StructRef', struct_name: 'UpkeepState' },
        { kind: 'StructRef', struct_name: 'Timeout' },
        { kind: 'address' },
        { kind: 'nullable', inner_ty_idx: 5 },
        { kind: 'cell' },
        { kind: 'cellOf', inner_ty_idx: 9 },
        { kind: 'StructRef', struct_name: 'Inner' },
        { kind: 'union', variants: [{ variant_ty_idx: 9, prefix_num: 0 }, { variant_ty_idx: 0, prefix_num: 1 }] },
        { kind: 'mapKV', key_ty_idx: 0, value_ty_idx: 5 },
        { kind: 'EnumRef', enum_name: 'Choice' },
        { kind: 'AliasRef', alias_name: 'Remainder' },
        { kind: 'uintN', n: 8 }
      ],
      declarations: [
        { kind: 'struct', name: 'Timeout', ty_idx: 4, prefix: { prefix_num: 1, prefix_len: 32 }, fields: [{ name: 'roundId', ty_idx: 0 }] },
        {
          kind: 'struct',
          name: 'UpkeepState',
          ty_idx: 3,
          prefix: { prefix_num: 2, prefix_len: 32 },
          fields: [
            { name: 'player', ty_idx: 6 },
            { name: 'payload', ty_idx: 8 },
            { name: 'either', ty_idx: 10 },
            { name: 'seats', ty_idx: 11 },
            { name: 'choice', ty_idx: 12 },
            { name: 'rest', ty_idx: 13, client_ty_idx: 10 }
          ]
        },
        { kind: 'struct', name: 'Inner', ty_idx: 9, fields: [{ name: 'x', ty_idx: 0 }] },
        { kind: 'enum', name: 'Choice', ty_idx: 12, encoded_as_ty_idx: 14, members: [{ name: 'Low', value: '0' }] },
        { kind: 'alias', name: 'Remainder', ty_idx: 13, target_ty_idx: 7 }
      ],
      emitted_events: [{ body_ty_idx: 3 }],
      get_methods: [
        { name: 'get_upkeep_state', parameters: [], return_ty_idx: 3 },
        { name: 'get_version', parameters: [], return_ty_idx: 2 }
      ]
    } as unknown as VersionAbi;

    // Puts an unrelated type at index 0, so each type index moves by 1.
    const shiftIndexes = (value: unknown): unknown => {
      if (Array.isArray(value)) {
        return value.map(shiftIndexes);
      }
      if (value !== null && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            key.endsWith('ty_idx') ? (Array.isArray(item) ? item.map((index: number) => index + 1) : (item as number) + 1) : shiftIndexes(item)
          ])
        );
      }
      return value;
    };
    const shifted = shiftIndexes(abi) as { unique_types: unknown[] };
    shifted.unique_types.unshift({ kind: 'slice' });

    const hash = (input: unknown): string => abiHash(upkeepLayout(input as VersionAbi));
    const withDeclaration = (name: string, change: Record<string, unknown>): unknown => ({
      ...abi,
      declarations: abi.declarations.map((entry) => (entry.name === name ? { ...entry, ...change } : entry))
    });

    test('versioning#3 an unrelated type that moves each type index keeps the upkeep hash', () => {
      expect(JSON.stringify(upkeepLayout(abi))).not.toContain('ty_idx');
      expect(hash(shifted)).toBe(hash(abi));
    });

    test('versioning#3 a changed enum member in the upkeep layout changes the upkeep hash', () => {
      expect(hash(withDeclaration('Choice', { members: [{ name: 'Low', value: '1' }] }))).not.toBe(hash(abi));
    });

    test('versioning#3 a changed alias target in the upkeep layout changes the upkeep hash', () => {
      expect(hash(withDeclaration('Remainder', { target_ty_idx: 5 }))).not.toBe(hash(abi));
    });

    test('versioning#3 a changed field of a struct inside a cell in the upkeep layout changes the upkeep hash', () => {
      expect(hash(withDeclaration('Inner', { fields: [{ name: 'y', ty_idx: 0 }] }))).not.toBe(hash(abi));
    });
  });

  test('versioning#4 a computed hash that differs from the stored hash fails', () => {
    const stored = file('0.1.0', { ...base, GameTable: 'stale' });
    expect(checkVersion(stored, base, null, RELEASED)).toEqual(['The computed hash GameTable differs from the hash in version.json']);
    expect(checkVersion(file('0.1.0', base), base, null, RELEASED)).toEqual([]);
  });

  test('versioning#2 versioning#4 with no release tag a changed hash with the same version passes', () => {
    const changed = hashesWith('GameTable-timeout-changed.json');
    expect(checkVersion(file('0.1.0', changed), changed, previous, false)).toEqual([]);
    // The same files with the release tag fail.
    expect(checkVersion(file('0.1.0', changed), changed, previous, RELEASED)).not.toEqual([]);
  });

  test('versioning#4 with no release tag a stored hash that differs from the computed hash fails', () => {
    const changed = hashesWith('GameTable-extra-getter.json');
    expect(checkVersion(file('0.1.0', base), changed, previous, false)).toEqual([
      'The computed hash GameTable differs from the hash in version.json'
    ]);
  });

  test('versioning#4 the ABI hash does not depend on the order of the keys', () => {
    expect(abiHash({ a: 1, b: { c: 2, d: 3 } })).toBe(abiHash({ b: { d: 3, c: 2 }, a: 1 }));
    expect(abiHash({ a: 1 })).not.toBe(abiHash({ a: 2 }));
  });
});
