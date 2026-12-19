import { describe, expect, test } from 'bun:test';
import { maintainerState } from './maintainer-state';

describe('maintainer state', () => {
  test('demo#6 maintainerState uses 10 times the reserve', () => {
    const reserve = 70_000_000n;
    expect(maintainerState(700_000_000n, reserve)).toBe('ok');
    expect(maintainerState(699_999_999n, reserve)).toBe('low');
    expect(maintainerState(70_000_000n, reserve)).toBe('low');
    expect(maintainerState(69_999_999n, reserve)).toBe('too low');
  });
});
