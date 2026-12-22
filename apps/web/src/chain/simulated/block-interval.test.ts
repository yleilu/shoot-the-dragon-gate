import { describe, expect, test } from 'bun:test';
import { BlockIntervalInvalid, DEFAULT_BLOCK_MS, parseBlockInterval } from './block-interval';

describe('parseBlockInterval', () => {
  test('no parameter gives 400', () => {
    expect(DEFAULT_BLOCK_MS).toBe(400);
    expect(parseBlockInterval(null)).toBe(400);
  });

  test('0 and 10000 are valid', () => {
    expect(parseBlockInterval('0')).toBe(0);
    expect(parseBlockInterval('10000')).toBe(10000);
    expect(parseBlockInterval('250')).toBe(250);
  });

  test.each(['-1', '10001', '1.5', 'abc', '', ' 5'])('the text %p throws BlockIntervalInvalid', (text) => {
    expect(() => parseBlockInterval(text)).toThrow(BlockIntervalInvalid);
    expect(() => parseBlockInterval(text)).toThrow(`?blockMs=${text} is not a whole number from 0 to 10000`);
  });
});
