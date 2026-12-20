import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { readTestNames } from './test-names';

const fixtures = fileURLToPath(new URL('../fixtures', import.meta.url));

describe('test names', () => {
  test('testing#2 readTestNames reads the names of e2e and tsx test files', () => {
    expect(readTestNames([`${fixtures}/test-names-web`]).sort()).toEqual(['demo#4 a', 'demo#5 b']);
  });
});
