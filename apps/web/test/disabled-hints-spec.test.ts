import { describe, expect, test } from 'bun:test';
import { DISABLED_HINTS } from '../src/game/hints';
import { plainCell, specTableRows } from './spec-tables';

describe('demo.md Disabled controls', () => {
  test('demo#8 the console holds the hint of each row of the table, in the order of the spec', () => {
    const specHints = specTableRows('Disabled controls').map(([, , hint = '']) => plainCell(hint));

    expect<readonly string[]>(Object.values(DISABLED_HINTS)).toEqual(specHints);
  });
});
