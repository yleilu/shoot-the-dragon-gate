import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import {
  findBadTopLevelFolders,
  findTestCodeInGameTable,
  findTestTableDeploys,
  testTableDeployRoots
} from './source-search';

const fixtures = fileURLToPath(new URL('../fixtures', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

describe('source search', () => {
  test('test-table#1 the search of GameTable and its imports finds no test code', () => {
    expect(findTestCodeInGameTable(`${repoRoot}/contracts/contracts/GameTable.tolk`)).toEqual([]);
  });

  test('test-table#3 the search of GameLobby and its imports finds no test code', () => {
    expect(findTestCodeInGameTable(`${repoRoot}/contracts/contracts/GameLobby.tolk`)).toEqual([]);
  });

  test('test-table#1 a fixture GameTable that imports test-cards fails the search', () => {
    expect(findTestCodeInGameTable(`${fixtures}/contracts-bad/GameTable.tolk`)).toEqual([
      `${fixtures}/contracts-bad/test-cards.tolk`
    ]);
  });

  test('test-table#1 test code behind an alias import from Acton.toml fails the search', () => {
    const entry = `${fixtures}/contracts-alias/contracts/GameTable.tolk`;
    expect(findTestCodeInGameTable(entry)).toEqual([`${fixtures}/contracts-alias/shared/test-cards.tolk`]);
  });

  test('test-table#1 the search skips @stdlib and @acton imports', () => {
    expect(findTestCodeInGameTable(`${fixtures}/contracts-alias-ok/contracts/GameTable.tolk`)).toEqual([]);
  });

  test('test-table#1 the search fails when the alias acton does not map to .acton', () => {
    const entry = `${fixtures}/contracts-alias-bad/contracts/GameTable.tolk`;
    expect(() => findTestCodeInGameTable(entry)).toThrow('the alias @acton maps to contracts, not to the library');
  });

  test('test-table#1 the search fails when the alias stdlib maps to a folder', () => {
    const entry = `${fixtures}/contracts-stdlib-bad/contracts/GameTable.tolk`;
    expect(() => findTestCodeInGameTable(entry)).toThrow('the alias @stdlib maps to shared, not to the library');
  });

  test('test-table#1 an import that does not resolve throws', () => {
    const missing = `${fixtures}/contracts-unresolved/contracts/GameTable.tolk`;
    expect(() => findTestCodeInGameTable(missing)).toThrow('missing-file');
    // The alias fixture has no unresolved import, so it does not throw.
    expect(() => findTestCodeInGameTable(`${fixtures}/contracts-alias/contracts/GameTable.tolk`)).not.toThrow();
  });

  test('test-table#3 findTestTableDeploys searches the testnet folder of the console', () => {
    expect(testTableDeployRoots).toEqual(['contracts/scripts', 'apps/web/src/chain/testnet']);
    expect(findTestTableDeploys(testTableDeployRoots.map((root) => `${repoRoot}/${root}`))).toEqual([]);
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
