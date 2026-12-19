import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import { checkCoverage, readCoverage, readMergedCoverage, reportPaths } from './coverage';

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
