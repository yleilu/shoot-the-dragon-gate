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
