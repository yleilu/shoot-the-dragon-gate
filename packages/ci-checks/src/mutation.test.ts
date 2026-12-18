import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import { checkMutation, formatMutationReport, readMutationSession } from './mutation';

const readFixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../fixtures/mutation/${name}`, import.meta.url)), 'utf8');

test('testing#5 the mutation check fails on a result with 89% killed mutants', () => {
  const session = readMutationSession(readFixture('score-89.jsonl'));
  expect(session.share).toBe(89);
  expect(checkMutation(session.share)).toBe(false);
});

test('testing#5 the mutation check passes with 90%', () => {
  const session = readMutationSession(readFixture('score-90.jsonl'));
  expect(session.share).toBe(90);
  expect(checkMutation(session.share)).toBe(true);
});

test('testing#5 the mutation report prints the share of killed mutants of the contract', () => {
  const session = readMutationSession(readFixture('score-90.jsonl'));
  expect(session).toEqual({ contract: 'GameTable', killed: 90, total: 100, share: 90 });
  expect(formatMutationReport(session)).toBe('GameTable: 90% killed (90/100)');
});

test('testing#5 the mutation report floors the share, so 89.96% never prints as 90%', () => {
  const session = { contract: 'GameTable', killed: 2249, total: 2500, share: 89.96 };
  expect(checkMutation(session.share)).toBe(false);
  expect(formatMutationReport(session)).toBe('GameTable: 89.9% killed (2249/2500)');
});
