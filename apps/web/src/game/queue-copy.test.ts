import { describe, expect, test } from 'bun:test';
import { afterDraw } from './queue-copy';

describe('queue copy', () => {
  test('demo#4 afterDraw removes the first card and keeps an empty queue empty', () => {
    expect(afterDraw([4, 9, 2])).toEqual([9, 2]);
    expect(afterDraw([])).toEqual([]);
  });
});
