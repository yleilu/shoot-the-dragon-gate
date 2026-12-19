import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import { reachableFunctions } from './reachability';

const mainFile = fileURLToPath(new URL('../fixtures/reachability/contracts/Main.tolk', import.meta.url));

test('testing#5 reachableFunctions holds the called function and not the uncalled one', () => {
  const reachable = reachableFunctions(mainFile);
  expect(reachable.has('onInternalMessage')).toBe(true);
  expect(reachable.has('calledHelper')).toBe(true);
  expect(reachable.has('uncalledHelper')).toBe(false);
});

test('testing#5 reachableFunctions holds a function that a reachable body passes as a value', () => {
  expect(reachableFunctions(mainFile).has('passedHelper')).toBe(true);
});
