import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import * as fees from './fees';

const contractsDir = join(import.meta.dir, '../../../contracts/contracts');
const sources = ['fees.tolk', 'lobby-handlers.tolk', 'test-cards.tolk'].map((file) =>
  readFileSync(join(contractsDir, file), 'utf8'),
);
const pattern = /const (MIN_TON_\w+): coins = ton\("([0-9.]+)"\)/g;

const toNano = (ton: string): bigint => {
  const [whole, fraction = ''] = ton.split('.');

  return BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, '0'));
};

const tolkMinimums = sources
  .flatMap((source) => [...source.matchAll(pattern)])
  .map(([, name, value]) => ({ name, nano: toNano(value) }));

const exported = fees as Readonly<Record<string, unknown>>;

describe('fees', () => {
  test('demo#2 the Tolk sources hold the nine minimum TON constants', () => {
    expect(tolkMinimums.map(({ name }) => name).sort()).toEqual(
      [
        'MIN_TON_INIT_TABLE',
        'MIN_TON_JOIN',
        'MIN_TON_LEAVE',
        'MIN_TON_OPEN_TABLE',
        'MIN_TON_PASS',
        'MIN_TON_SET_NEXT_CARDS',
        'MIN_TON_SHOOT',
        'MIN_TON_TIMEOUT',
        'MIN_TON_WITHDRAW',
      ].sort(),
    );
  });

  test.each(tolkMinimums)('demo#2 each minimum TON constant equals the constant in the Tolk source: $name', ({ name, nano }) => {
    expect(exported[name]).toBe(nano);
  });

  test('demo#2 the console deposit and reserve amounts have the spec values', () => {
    expect(fees.DEPOSIT_TON).toBe(100_000_000n);
    expect(fees.DEPOSIT_FORWARD_TON).toBe(10_000_000n);
    expect(fees.TIMEOUT_RESERVE).toBe(fees.MIN_TON_TIMEOUT + 10_000_000n);
  });
});
