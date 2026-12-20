import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { checkJettonHashes } from './jetton-hash';

const fixtures = fileURLToPath(new URL('../fixtures', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

describe('jetton hash check', () => {
  test('jetton#1 jetton#2 the hash check passes on the jetton copy of the repo', () => {
    expect(checkJettonHashes(`${repoRoot}/contracts`)).toEqual([]);
  });

  test('jetton#1 jetton#2 the hash check passes on the ok fixture', () => {
    expect(checkJettonHashes(`${fixtures}/jetton-ok`)).toEqual([]);
  });

  test('jetton#1 jetton#2 a fixture with one changed byte fails the hash check', () => {
    expect(checkJettonHashes(`${fixtures}/jetton-changed`)).toEqual(['Changed file: jetton/a.txt']);
  });

  test('jetton#1 jetton#2 a file that the hash file does not list fails the hash check', () => {
    expect(checkJettonHashes(`${fixtures}/jetton-extra`)).toEqual(['Unlisted file: jetton/b.txt']);
  });

  test('jetton#1 jetton#2 a listed file that is missing fails the hash check', () => {
    expect(checkJettonHashes(`${fixtures}/jetton-missing`)).toEqual(['Missing file: jetton/c.txt']);
  });
});
