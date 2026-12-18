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

test('testing#5 the mutation report fails when the session_finished line is missing', () => {
  expect(() => readMutationSession(readFixture('no-finished.jsonl'))).toThrow('session_finished');
});

test('testing#5 the mutation report fails when a count is missing', () => {
  expect(() => readMutationSession(readFixture('missing-count.jsonl'))).toThrow('survived');
});

test('testing#5 the mutation report fails on a session with 0 mutants', () => {
  expect(() => readMutationSession(readFixture('zero-mutants.jsonl'))).toThrow('0 mutants');
});

const runCli = (...args: string[]): { exitCode: number; stderr: string } => {
  const result = Bun.spawnSync(['bun', fileURLToPath(new URL('./mutation.ts', import.meta.url)), ...args], {
    stdout: 'pipe',
    stderr: 'pipe'
  });
  return { exitCode: result.exitCode, stderr: result.stderr.toString() };
};

const fixturePath = (name: string): string =>
  fileURLToPath(new URL(`../fixtures/mutation/${name}`, import.meta.url));

test('testing#5 mutation-report --gate exits 1 below 90% and 0 at 90%', () => {
  expect(runCli('--gate', fixturePath('score-89.jsonl')).exitCode).toBe(1);
  expect(runCli('--gate', fixturePath('score-90.jsonl')).exitCode).toBe(0);
});

test('testing#5 mutation-report without --gate exits 0 below 90%', () => {
  expect(runCli(fixturePath('score-89.jsonl')).exitCode).toBe(0);
});

test('testing#5 mutation-report exits 2 on a session that it rejects', () => {
  const result = runCli('--gate', fixturePath('zero-mutants.jsonl'));
  expect(result.exitCode).toBe(2);
  expect(result.stderr).toContain('0 mutants');
});
