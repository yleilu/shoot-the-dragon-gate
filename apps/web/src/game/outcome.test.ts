import { describe, expect, test } from 'bun:test';
import { resultLine, resultText } from './outcome';

describe('outcome', () => {
  test('demo#4 resultLine gives the outcome of each preset', () => {
    expect(resultLine(2, 8, 4)).toEqual({ kind: 'between' });
    expect(resultText(resultLine(2, 8, 4))).toBe('win 1×');
    expect(resultLine(2, 8, 8)).toEqual({ kind: 'post' });
    expect(resultText(resultLine(2, 8, 8))).toBe('lose 2×');
    expect(resultLine(2, 8, 2)).toEqual({ kind: 'post' });
    expect(resultLine(5, 5, 7)).toEqual({ kind: 'equal', high: 'win', low: 'lose' });
    expect(resultText(resultLine(5, 5, 7))).toBe('High: win 1× · Low: lose 1×');
    expect(resultLine(4, 5, null)).toEqual({ kind: 'adjacent' });
    expect(resultText(resultLine(4, 5, null))).toBe('no move');
    expect(resultLine(5, 5, 5)).toEqual({ kind: 'same' });
    expect(resultText(resultLine(5, 5, 5))).toBe('lose 3×');
    expect(resultLine(2, 8, 0)).toEqual({ kind: 'outside' });
    expect(resultText(resultLine(2, 8, 0))).toBe('lose 1×');
  });

  test('demo#4 resultLine orders the gates and flips High and Low below the gate', () => {
    expect(resultLine(8, 2, 4)).toEqual({ kind: 'between' });
    expect(resultLine(5, 5, 3)).toEqual({ kind: 'equal', high: 'lose', low: 'win' });
    expect(resultLine(4, 5, 9)).toEqual({ kind: 'adjacent' });
  });

  test('demo#4 resultLine needs a hit card when the gates are not adjacent', () => {
    expect(() => resultLine(2, 8, null)).toThrow();
  });
});
