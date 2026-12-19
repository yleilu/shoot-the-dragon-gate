import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';

import { checkMutation, formatMutationReport, notCalledByContract, readMutationSession } from './mutation';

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
  expect(session).toEqual({ contract: 'GameTable', killed: 90, total: 100, share: 90, excluded: 0 });
  expect(formatMutationReport(session)).toBe('GameTable: 90% killed (90/100), 0 excluded');
});

test('testing#5 the mutation report floors the share, so 89.96% never prints as 90%', () => {
  const session = { contract: 'GameTable', killed: 2249, total: 2500, share: 89.96, excluded: 0 };
  expect(checkMutation(session.share)).toBe(false);
  expect(formatMutationReport(session)).toBe('GameTable: 89.9% killed (2249/2500), 0 excluded');
});

test('testing#5 the mutation report fails when the session_finished line is missing', () => {
  expect(() => readMutationSession(readFixture('no-finished.jsonl'))).toThrow('session_finished');
});

test('testing#5 the mutation report fails when a count is missing', () => {
  expect(() => readMutationSession(readFixture('missing-count.jsonl'))).toThrow('survived');
});

test('testing#5 the mutation report fails when a count is null', () => {
  expect(() => readMutationSession(readFixture('null-count.jsonl'))).toThrow('survived');
});

test('testing#5 the mutation report fails on a session with 0 mutants', () => {
  expect(() => readMutationSession(readFixture('zero-mutants.jsonl'))).toThrow('0 mutants');
});

const mainFile = fileURLToPath(new URL('../fixtures/reachability/contracts/Main.tolk', import.meta.url));

test('testing#5 a survivor in a function that the contract does not call does not count', () => {
  const session = readMutationSession(readFixture('survivor-unreachable.jsonl'), notCalledByContract(mainFile));
  expect(session).toEqual({ contract: 'Main', killed: 9, total: 9, share: 100, excluded: 1 });
});

test('testing#5 a survivor in the jetton copy does not count', () => {
  const session = readMutationSession(readFixture('survivor-jetton.jsonl'), notCalledByContract(mainFile));
  expect(session).toEqual({ contract: 'Main', killed: 9, total: 9, share: 100, excluded: 1 });
});

test('testing#5 a survivor in a called function counts', () => {
  const session = readMutationSession(readFixture('survivor-called.jsonl'), notCalledByContract(mainFile));
  expect(session).toEqual({ contract: 'Main', killed: 9, total: 10, share: 90, excluded: 0 });
});

test('testing#5 a survivor outside each function counts', () => {
  const session = readMutationSession(readFixture('survivor-outside.jsonl'), notCalledByContract(mainFile));
  expect(session).toEqual({ contract: 'Main', killed: 9, total: 10, share: 90, excluded: 0 });
});

test('testing#5 with no exclusion a survivor in a function that the contract does not call counts', () => {
  const session = readMutationSession(readFixture('survivor-unreachable.jsonl'));
  expect(session).toEqual({ contract: 'Main', killed: 9, total: 10, share: 90, excluded: 0 });
});

const runCli = (...args: string[]): { exitCode: number; stderr: string; stdout: string } => {
  const result = Bun.spawnSync(['bun', fileURLToPath(new URL('./mutation.ts', import.meta.url)), ...args], {
    stdout: 'pipe',
    stderr: 'pipe'
  });
  return { exitCode: result.exitCode, stderr: result.stderr.toString(), stdout: result.stdout.toString() };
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

test('testing#5 mutation-report --contract-file prints the excluded survivors and gates without them', () => {
  const result = runCli('--gate', '--contract-file', mainFile, fixturePath('survivor-unreachable.jsonl'));
  expect(result.stdout.trim()).toBe('Main: 100% killed (9/9), 1 excluded');
  expect(result.exitCode).toBe(0);
});
