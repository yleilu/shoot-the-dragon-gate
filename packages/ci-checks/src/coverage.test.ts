import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import {
  checkContractCoverage,
  checkCoverage,
  contractCoverageLog,
  GAME_CONTRACT_NAMES,
  gameContractFiles,
  readContractCoverage,
  readCoverage,
  readMergedCoverage,
  reportPaths
} from './coverage';

const REPO_ROOT = '/repo';

const readFixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../fixtures/coverage/${name}`, import.meta.url)), 'utf8');

test('testing#5 the coverage check fails on a report with 99% line coverage of a game contract', () => {
  const coverage = readCoverage(readFixture('line-99.txt'), REPO_ROOT);
  expect(coverage.lines).toEqual({ hit: 99, total: 100 });
  expect(checkCoverage(coverage)).toEqual(['Line coverage is 99.0%, below 100%']);
});

test('testing#5 the coverage check passes with 100% line coverage and 90% branch coverage', () => {
  const coverage = readCoverage(readFixture('full.txt'), REPO_ROOT);
  expect(coverage).toEqual({ lines: { hit: 100, total: 100 }, branches: { hit: 9, total: 10 } });
  expect(checkCoverage(coverage)).toEqual([]);
});

test('testing#5 the coverage check ignores a report line of a file in contracts/jetton', () => {
  const coverage = readCoverage(readFixture('jetton-gap.txt'), REPO_ROOT);
  expect(coverage.lines).toEqual({ hit: 100, total: 100 });
  expect(coverage.branches).toEqual({ hit: 2, total: 2 });
  expect(checkCoverage(coverage)).toEqual([]);
});

test('testing#5 the coverage check fails on a report with lines but no branch of a game contract', () => {
  const coverage = readCoverage(readFixture('branch-0.txt'), REPO_ROOT);
  expect(coverage).toEqual({ lines: { hit: 100, total: 100 }, branches: { hit: 0, total: 0 } });
  expect(checkCoverage(coverage)).toEqual(['The report holds no branch of a game contract']);
});

test('testing#5 the coverage check fails on an unknown branch outcome kind', () => {
  expect(() => readCoverage(readFixture('unknown-kind.txt'), REPO_ROOT)).toThrow(
    'Unknown branch outcome kind "maybe" in /repo/contracts/contracts/Game.tolk:30'
  );
});

test('testing#5 one report alone misses a line and a branch outcome that the other report covers', () => {
  expect(readCoverage(readFixture('merge-a.txt'), REPO_ROOT)).toEqual({
    lines: { hit: 2, total: 3 },
    branches: { hit: 1, total: 2 }
  });
});

test('testing#5 the merge counts a line and a branch outcome as covered when one report covers them', () => {
  const coverage = readMergedCoverage([readFixture('merge-a.txt'), readFixture('merge-b.txt')], REPO_ROOT);
  expect(coverage).toEqual({ lines: { hit: 3, total: 3 }, branches: { hit: 2, total: 2 } });
  expect(checkCoverage(coverage)).toEqual([]);
});

test('testing#5 the merge keeps a line that no report covers as missed', () => {
  const coverage = readMergedCoverage([readFixture('merge-a.txt'), readFixture('merge-a.txt')], REPO_ROOT);
  expect(coverage).toEqual({ lines: { hit: 2, total: 3 }, branches: { hit: 1, total: 2 } });
});

test('testing#5 the coverage check reads each text report of a directory', () => {
  const dir = fileURLToPath(new URL('../fixtures/coverage', import.meta.url));
  const paths = reportPaths([dir]);
  expect(paths).toContain(join(dir, 'merge-a.txt'));
  expect(paths).toContain(join(dir, 'merge-b.txt'));
  expect(reportPaths([join(dir, 'full.txt')])).toEqual([join(dir, 'full.txt')]);
});

// The repository root of the fixture import closure: GameTable, TestGameTable and GameLobby each
// import shared.tolk. Only TestGameTable imports test-only.tolk. GameTable also imports a jetton file.
const CLOSURE_ROOT = fileURLToPath(new URL('../fixtures/coverage-closure', import.meta.url));

const fixtureContracts = () => GAME_CONTRACT_NAMES.map((name) => ({ name, files: gameContractFiles(CLOSURE_ROOT, name) }));

test('testing#5 on a fixture import closure each game contract holds its contract file and the files it imports in contracts/contracts', () => {
  expect(fixtureContracts()).toEqual([
    { name: 'GameTable', files: ['contracts/contracts/GameTable.tolk', 'contracts/contracts/shared.tolk'] },
    {
      name: 'TestGameTable',
      files: ['contracts/contracts/TestGameTable.tolk', 'contracts/contracts/shared.tolk', 'contracts/contracts/test-only.tolk']
    },
    { name: 'GameLobby', files: ['contracts/contracts/GameLobby.tolk', 'contracts/contracts/shared.tolk'] }
  ]);
});

test('testing#5 the coverage check counts a shared module in each contract that imports it and a TestGameTable-only file in no other contract', () => {
  const results = readContractCoverage([readFixture('per-contract.txt')], REPO_ROOT, fixtureContracts());
  expect(results).toEqual([
    { name: 'GameTable', coverage: { lines: { hit: 6, total: 6 }, branches: { hit: 10, total: 10 } } },
    { name: 'TestGameTable', coverage: { lines: { hit: 4, total: 4 }, branches: { hit: 3, total: 4 } } },
    { name: 'GameLobby', coverage: { lines: { hit: 3, total: 3 }, branches: { hit: 4, total: 4 } } }
  ]);
});

test('testing#5 the coverage check fails and names the contract when the merged total passes but one game contract has a branch coverage below 90%', () => {
  const texts = [readFixture('per-contract.txt')];
  const merged = readMergedCoverage(texts, REPO_ROOT);
  expect(merged).toEqual({ lines: { hit: 9, total: 9 }, branches: { hit: 13, total: 14 } });
  expect(checkCoverage(merged)).toEqual([]);
  const results = readContractCoverage(texts, REPO_ROOT, fixtureContracts());
  expect(checkContractCoverage(results)).toEqual(['TestGameTable: Branch coverage is 75.0%, below 90%']);
});

test('testing#5 the coverage check passes when each game contract has 100% line coverage and at least 90% branch coverage', () => {
  const results = readContractCoverage([readFixture('per-contract.txt')], REPO_ROOT, [
    { name: 'GameTable', files: ['contracts/contracts/GameTable.tolk', 'contracts/contracts/shared.tolk'] }
  ]);
  expect(checkContractCoverage(results)).toEqual([]);
});

test('testing#5 the coverage check reports the line coverage and the branch coverage of each game contract', () => {
  const results = readContractCoverage([readFixture('per-contract.txt')], REPO_ROOT, fixtureContracts());
  expect(contractCoverageLog(results)).toEqual([
    'GameTable: lines 6/6 (100.00%), branches 10/10 (100.00%)',
    'TestGameTable: lines 4/4 (100.00%), branches 3/4 (75.00%)',
    'GameLobby: lines 3/3 (100.00%), branches 4/4 (100.00%)'
  ]);
});
