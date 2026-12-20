import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import { checkAbi, diffAbi } from './abi-diff';
import type { Abi } from './abi-diff';

const readFixture = (name: string): Abi =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../fixtures/abi/${name}`, import.meta.url)), 'utf8')) as Abi;

test('test-table#1 the ABI of TestGameTable less the ABI of GameTable is exactly SetNextCards and the getters are equal', () => {
  const diff = diffAbi(readFixture('GameTable.json'), readFixture('TestGameTable.json'));
  expect(diff).toEqual({ extraMessages: ['SetNextCards'], missingMessages: [], getterDiff: [] });
  expect(checkAbi(diff)).toEqual([]);
});

test('test-table#1 a fixture ABI of GameTable with one extra getter fails the check', () => {
  const diff = diffAbi(readFixture('GameTable-extra-getter.json'), readFixture('TestGameTable.json'));
  expect(diff.getterDiff).toEqual(['only in GameTable: get_extra']);
  expect(checkAbi(diff)).toEqual(['Getter difference: only in GameTable: get_extra']);
});

test('test-table#1 a message that TestGameTable lists two times fails the ABI check', () => {
  const diff = diffAbi(readFixture('GameTable.json'), readFixture('TestGameTable-duplicate.json'));
  expect(diff.extraMessages).toEqual(['Join', 'SetNextCards']);
  expect(checkAbi(diff)).toEqual(['Extra messages must be SetNextCards, found: Join,SetNextCards']);
});

test('test-table#1 a message that GameTable lists two times is missing one time in TestGameTable', () => {
  const diff = diffAbi(readFixture('TestGameTable-duplicate.json'), readFixture('TestGameTable.json'));
  expect(diff.missingMessages).toEqual(['Join']);
});

test('test-table#1 the ABI check exits 2 with a message when the ABI folder is missing', () => {
  const result = Bun.spawnSync(['bun', 'run', 'packages/ci-checks/src/abi-diff.ts', 'fixtures/no-such-dir'], {
    cwd: fileURLToPath(new URL('../../..', import.meta.url))
  });
  const stderr = result.stderr.toString();
  expect(result.exitCode).toBe(2);
  expect(stderr).toContain('ABI folder not found: fixtures/no-such-dir');
  expect(stderr).not.toContain('at ');
});

test('test-table#1 the ABI check exits 2 with a message when an ABI file is missing', () => {
  const result = Bun.spawnSync(['bun', 'run', 'packages/ci-checks/src/abi-diff.ts', 'packages/ci-checks/fixtures'], {
    cwd: fileURLToPath(new URL('../../..', import.meta.url))
  });
  const stderr = result.stderr.toString();
  expect(result.exitCode).toBe(2);
  expect(stderr).toContain('ABI file not found:');
  expect(stderr).not.toContain('at ');
});
