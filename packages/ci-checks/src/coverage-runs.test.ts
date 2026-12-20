import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import { coverageRuns, repoCoverageRuns } from './coverage-runs';

const CONTRACTS_DIR = fileURLToPath(new URL('../../../contracts', import.meta.url));

test('testing#5 the coverage runs leave out each invariant fuzz test file', () => {
  const runs = coverageRuns(['invariants.test.tolk', 'invariants-pots.test.tolk', 'rules-gates.test.tolk']);
  expect(runs.map((run) => run.testFile)).toEqual(['tests/rules-gates.test.tolk']);
});

test('testing#5 the coverage runs hold one run with its own report for each other test file', () => {
  const runs = coverageRuns(['money.test.tolk', 'cards.test.tolk', 'helpers', 'rules-setup.tolk']);
  expect(runs).toEqual([
    { testFile: 'tests/cards.test.tolk', report: 'build/coverage/cards.test.txt' },
    { testFile: 'tests/money.test.tolk', report: 'build/coverage/money.test.txt' }
  ]);
});

test('testing#5 the coverage runs of the repo hold no invariant fuzz test and no jetton test', () => {
  const files = repoCoverageRuns(CONTRACTS_DIR).map((run) => run.testFile);
  expect(files).toContain('tests/rules-gates.test.tolk');
  expect(files.filter((file) => /(^|\/)invariants[^/]*\.test\.tolk$/.test(file))).toEqual([]);
  expect(files.filter((file) => file.startsWith('jetton/'))).toEqual([]);
});
