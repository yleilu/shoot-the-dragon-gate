import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { findChainImportsOutsideChain, findTimeoutBuilds } from './console-search';

const fixtures = fileURLToPath(new URL('../fixtures/console', import.meta.url));

describe('console search', () => {
  test('demo#1 findTimeoutBuilds finds a Timeout build in a page component', () => {
    expect(findTimeoutBuilds(`${fixtures}/bad`)).toEqual([`${fixtures}/bad/src/pages/Table.tsx`]);
    // Positive side: the maintainer file builds a Timeout and the search allows it.
    expect(findTimeoutBuilds(`${fixtures}/good`)).toEqual([]);
    expect(findTimeoutBuilds(`${fixtures}/missing`)).toEqual([]);
  });

  test('demo#3 findChainImportsOutsideChain finds the sandbox import outside the chain module', () => {
    expect(findChainImportsOutsideChain(`${fixtures}/bad`)).toEqual([`${fixtures}/bad/src/pages/Table.tsx`]);
    // Positive side: the chain folder imports the sandbox and the search allows it.
    expect(findChainImportsOutsideChain(`${fixtures}/good`)).toEqual([]);
    expect(findChainImportsOutsideChain(`${fixtures}/missing`)).toEqual([]);
  });

  test('demo#3 a testnet import outside apps/web/src/chain fails the console search', () => {
    expect(findChainImportsOutsideChain(`${fixtures}/testnet-bad`)).toEqual([`${fixtures}/testnet-bad/src/components/Status.tsx`]);
    // Positive side: the testnet chain connection imports the backend API and the search allows it.
    expect(findChainImportsOutsideChain(`${fixtures}/good`)).toEqual([]);
  });
});
