import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { errorName } from './errors';

const contractsDir = join(import.meta.dir, '../../../contracts/contracts');
const jettonDir = join(import.meta.dir, '../../../contracts/jetton/contracts');

const enumEntries = (file: string, enumName: string, dir = contractsDir): readonly (readonly [string, number])[] => {
  const source = readFileSync(join(dir, file), 'utf8');
  const body = source.match(new RegExp(`enum ${enumName} \\{([^}]*)\\}`))?.[1] ?? '';

  return [...body.matchAll(/^\s*(\w+) = (\d+)/gm)].map(([, name, code]) => [name, Number(code)]);
};

const tableErrors = enumEntries('table-errors.tolk', 'TableError');
const testTableErrors = enumEntries('test-cards.tolk', 'TestTableError');
const jettonErrors = enumEntries('errors.tolk', 'Errors', jettonDir);

describe('errorName', () => {
  test('demo#1 the Tolk sources hold the table error enums', () => {
    expect(tableErrors.length).toBeGreaterThan(20);
    expect(testTableErrors).toEqual([
      ['QueueTooLong', 1700],
      ['CardValue', 1701],
      ['NotInShoe', 1702],
    ]);
  });

  test.each([...tableErrors, ...testTableErrors])('demo#1 errorName gives the name of table error %s %d', (name, code) => {
    expect(errorName(code)).toBe(name);
  });

  test.each(jettonErrors)('demo#8 errorName gives the name of jetton wallet error %s %d', (name, code) => {
    expect(errorName(code)).toBe(name);
  });

  test('demo#8 the jetton source holds BalanceError 47', () => {
    expect(jettonErrors).toContainEqual(['BalanceError', 47]);
  });

  test('demo#1 errorName names the lobby code and the unknown opcode', () => {
    expect(errorName(1800)).toBe('OpenTonTooLow');
    expect(errorName(0xffff)).toBe('UnknownOpcode');
  });

  test('demo#1 errorName gives exit <code> for another code', () => {
    expect(errorName(7)).toBe('exit 7');
  });
});
