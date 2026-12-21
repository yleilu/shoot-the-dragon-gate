import { describe, expect, test } from 'bun:test';
import { ERROR_TEXTS, FALLBACK_TEXT, TESTNET_ERROR_TEXTS } from '../src/game/error-texts';
import { plainCell, specTableRows } from './spec-tables';

// The Fix cells of 1203 and 1402 end with a sentence that defines the slot <short> for the reader of
// the spec. The page shows the value in the slot, not the definition.
const withoutShortDefinition = (fix: string): string => fix.replace(/ <short> is [^.]*\.$/, '');

const specRows = specTableRows('Error texts').map(([code = '', name = '', from = '', why = '', fix = '']) => ({
  code,
  name: plainCell(name),
  from,
  why: plainCell(why),
  fix: withoutShortDefinition(plainCell(fix)),
}));

const testnetRows = specTableRows('Error texts', '**Testnet codes.**').map(([code = '', name = '', , why = '', fix = '']) => ({
  code,
  name: plainCell(name),
  why: plainCell(why),
  fix: plainCell(fix),
}));

describe('demo.md Error texts', () => {
  test('demo#8 the console holds each row of the table, in the order of the spec', () => {
    expect(ERROR_TEXTS.map(({ code, name }) => `${code} ${name}`)).toEqual(specRows.map(({ code, name }) => `${code} ${name}`));
  });

  test.each(specRows)('demo#8 the why text and the fix text of $code $name are the texts of the spec', ({ code, why, fix }) => {
    const row = ERROR_TEXTS.find((candidate) => candidate.code === code);

    expect(row).toMatchObject({ why, fix });
  });

  test('demo#8 the console holds each row of the testnet codes, in the order of the spec', () => {
    expect(TESTNET_ERROR_TEXTS).toEqual(testnetRows);
  });

  test('demo#8 the fallback lines are the lines of the spec', () => {
    expect(FALLBACK_TEXT).toEqual({
      why: 'No action of the console causes this code.',
      fix: 'Report it as a defect, with the code.',
    });
  });
});
