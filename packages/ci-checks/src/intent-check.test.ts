import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { findUncovered, runIntentCheck } from './intent-check';
import { readTestNames } from './test-names';

const fixtures = fileURLToPath(new URL('../fixtures', import.meta.url));
const alphaSpec = join(fixtures, 'specs/alpha.md');
const sampleSpec = join(fixtures, 'specs/sample.md');
const testRoot = join(fixtures, 'tests');

describe('intent check', () => {
  test('testing#2 the check fails on a fixture spec with an intent that no test name cites', () => {
    const result = runIntentCheck([alphaSpec], [testRoot]);
    expect(result.ok).toBe(false);
    expect(result.messages).toEqual([
      'Uncovered intent: alpha#1',
      'Uncovered intent: alpha#2',
      'Uncovered intent: alpha#3'
    ]);
  });

  test('testing#2 the check passes when a test name holds that intent id', () => {
    expect(runIntentCheck([sampleSpec], [testRoot])).toEqual({ ok: true, messages: [] });
  });

  test('testing#2 the check ignores a fixture spec that is not in its list', () => {
    // alpha.md exists in the fixtures and has no test, but it is not in the list.
    expect(runIntentCheck([sampleSpec], [testRoot]).ok).toBe(true);
  });

  test('testing#2 the check fails when two specs have the same name', () => {
    const other = join(mkdtempSync(join(tmpdir(), 'intent-check-')), 'sample.md');
    writeFileSync(other, '# Sample\n\n### Intent\n1. Other.\n');
    const result = runIntentCheck([sampleSpec, other], [testRoot]);
    expect(result.ok).toBe(false);
    expect(result.messages).toContain('Two specs have the name: sample');
  });

  test('testing#2 an id inside a longer spec name or a longer number does not count', () => {
    expect(findUncovered(['table#1'], ['test-table#1 a name'])).toEqual(['table#1']);
    expect(findUncovered(['round#1'], ['round#10 a name'])).toEqual(['round#1']);
    expect(findUncovered(['round#1'], ['xround#1 a name', 'round_round#1'])).toEqual(['round#1']);
    // Positive side: the same ids count when the name holds them as whole ids.
    expect(findUncovered(['table#1', 'round#1'], ['table#1 and round#1 a name'])).toEqual([]);
    expect(findUncovered(['round#1'], ['a name that ends with round#1'])).toEqual([]);
  });

  test('testing#2 readTestNames reads Tolk backtick names and bun test names', () => {
    expect([...readTestNames([testRoot])].sort()).toEqual([
      'sample#1 a Tolk test name',
      'sample#2 a bun it name',
      'sample#2 a bun test name'
    ]);
  });

  test('testing#2 readTestNames skips node_modules, fixtures and contracts/jetton below a root', () => {
    const root = mkdtempSync(join(tmpdir(), 'test-names-'));
    const tolk = (name: string): string => `get fun \`test ${name}\`() {}\n`;
    for (const dir of ['kept', 'node_modules/x', 'fixtures', 'contracts/jetton']) {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, 'a.test.tolk'), tolk(`${dir.replaceAll('/', '-')}#1`));
    }
    expect(readTestNames([root])).toEqual(['kept#1']);
    expect(readTestNames([join(root, 'missing')])).toEqual([]);
  });
});
