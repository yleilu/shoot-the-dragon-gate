import { describe, expect, test } from 'bun:test';
import { queueText, resultLineText } from './next-cards-text';

describe('demo#4 the lines of the next cards control', () => {
  test('demo#4 with a waiting turn the Result line has a "this turn" part and a "next round" part', () => {
    expect(resultLineText('3♠ 9♠ 9♥', 'lose 2×', true)).toBe('this turn: random; next round: 3♠ 9♠ 9♥ · lose 2×');
    expect(resultLineText('3♠ 9♠ 9♥', 'lose 2×', false)).toBe('3♠ 9♠ 9♥ · lose 2×');
  });

  test('demo#4 the queue status line shows the filler apart from the other cards', () => {
    expect(queueText([51, 2, 8, 21], true)).toBe('set · 4 cards · filler K♣ for this turn, then 3♠ 9♠ 9♥');
    expect(queueText([2, 8, 21], false)).toBe('set · 3 cards');
    expect(queueText([], false)).toBe('empty · the draws use random()');
  });
});
