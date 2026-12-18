import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { findBadTopLevelFolders, findTestCodeInGameTable, findTestTableDeploys } from './source-search';

const fixtures = fileURLToPath(new URL('../fixtures', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

describe('source search', () => {
  test('test-table#1 the search of GameTable and its imports finds no test code', () => {
    expect(findTestCodeInGameTable(`${repoRoot}/contracts/contracts/GameTable.tolk`)).toEqual([]);
  });

  test('test-table#1 a fixture GameTable that imports test-cards fails the search', () => {
    expect(findTestCodeInGameTable(`${fixtures}/contracts-bad/GameTable.tolk`)).toEqual([
      `${fixtures}/contracts-bad/test-cards.tolk`
    ]);
  });

  test('test-table#3 no deploy script deploys TestGameTable', () => {
    expect(findTestTableDeploys([`${repoRoot}/contracts/scripts`])).toEqual([]);
  });

  test('test-table#3 a fixture deploy script of TestGameTable fails the search', () => {
    expect(findTestTableDeploys([`${fixtures}/scripts-bad`, `${fixtures}/missing`])).toEqual([
      `${fixtures}/scripts-bad/deploy.tolk`
    ]);
  });

  test('repository#1 each top-level folder is contracts, apps, packages, docs or a dot folder', () => {
    expect(findBadTopLevelFolders(repoRoot)).toEqual([]);
    // Positive side: the fixture root holds a bad folder, and its docs and dot folders pass.
    expect(findBadTopLevelFolders(`${fixtures}/root-bad`)).toEqual(['tools']);
  });
});
