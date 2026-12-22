import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { specTableRows } from './spec-tables';

// demo.md *Acceptance criteria*: each row of *Error texts* is shown by at least one browser test,
// and each row of *Misuse cases* has a browser test. The misuse tests name each shown reaction as
// a `code: '<code> <Name>'` literal or a `toHaveText('<code> <Name>')` literal, and each case number in the test name: "case 5", "cases 8 to
// 10" or "cases 15 and 18", after `demo#8` or `demo#15 misuse`.

const E2E = join(import.meta.dir, '../e2e');

// Cases 46 to 49 need a prediction in the state message, so their test sits with the testnet predictions.
const PREDICTIONS_SOURCE = 'testnet-predictions.e2e.ts';

// Cases 43 and 45 need the fake backend and the stored test keys, so their tests sit with the testnet sends.
const TEST_KEYS_SOURCE = 'testnet-sends.e2e.ts';

const misuseSources = (): readonly string[] =>
  readdirSync(E2E)
    .filter((name) => (name.startsWith('misuse-') && name.endsWith('.e2e.ts')) || name === TEST_KEYS_SOURCE || name === PREDICTIONS_SOURCE)
    .map((name) => readFileSync(join(E2E, name), 'utf8'));

/** The code and name of each `code: '<code> <Name>'` and each `toHaveText('<code> <Name>')` literal in the sources. */
const shownReactions = (sources: readonly string[]): ReadonlySet<string> =>
  new Set(
    sources.flatMap((source) =>
      [...source.matchAll(/(?:code: |toHaveText\()'(-?\w+ \w+)'/g)].map(([, head]) => head ?? ''),
    ),
  );

/** The case numbers that the test names of the sources cover. */
const coveredCases = (sources: readonly string[]): ReadonlySet<number> =>
  new Set(
    sources.flatMap((source) =>
      [...source.matchAll(/demo#(?:8|15) (?:misuse )?cases? (\d+)(?: (to|and) (\d+))?/g)].flatMap(([, first = '', joiner, last]) => {
        const from = Number(first);
        if (last === undefined) {
          return [from];
        }
        const to = Number(last);

        return joiner === 'and' ? [from, to] : Array.from({ length: to - from + 1 }, (_, index) => from + index);
      }),
    ),
  );

const errorHeads = (): readonly string[] => specTableRows('Error texts').map(([code = '', name = '']) => `${code} ${name.replaceAll('`', '')}`);

const misuseCases = (): readonly number[] => specTableRows('Misuse cases').map(([number = '']) => Number(number));

describe('demo#8 misuse coverage helpers', () => {
  test('a code literal counts as a shown reaction, and a code in other text does not', () => {
    const shown = shownReactions(["await expectReaction(page, 'x', { code: '1400 BetBelowBlind' });", "// 1401 BetAbovePot"]);

    expect([...shown]).toEqual(['1400 BetBelowBlind']);
  });

  test('a toHaveText code literal counts as a shown reaction, and other text does not', () => {
    const shown = shownReactions(["await expect(row).toHaveText('1201 NotSeated');", "await expect(row).toHaveText('ok · Table 1 → 2 DGS');"]);

    expect([...shown]).toEqual(['1201 NotSeated']);
  });

  test('a case range, a case pair and a single case count, and a test name with no case does not', () => {
    const sources = ["test('demo#8 cases 8 to 10: a', ...); test('demo#8 cases 15 and 18: b', ...);", "test('demo#8 case 29: c'); test('demo#8 an ok')"];

    expect([...coveredCases(sources)].sort((a, b) => a - b)).toEqual([8, 9, 10, 15, 18, 29]);
  });
});

describe('demo#8 the misuse browser tests cover the spec tables', () => {
  test('each row of *Error texts* is shown by at least one misuse test', () => {
    const shown = shownReactions(misuseSources());
    const heads = errorHeads();

    expect(heads).toHaveLength(27);
    expect(heads.filter((head) => !shown.has(head))).toEqual([]);
  });

  test('each row of *Misuse cases* has a misuse test', () => {
    const covered = coveredCases(misuseSources());
    const cases = misuseCases();

    expect(cases).toHaveLength(49);
    expect(cases.filter((number) => !covered.has(number))).toEqual([]);
  });
});
