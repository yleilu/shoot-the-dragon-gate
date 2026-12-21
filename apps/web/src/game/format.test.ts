import { describe, expect, test } from 'bun:test';
import { formatAmount, formatClock, formatDgs, formatDgsOrDash, formatTon, formatTonOrDash, parseDgs, parseTon, playerLabel, shortAddress, UNIT } from './format';

describe('format', () => {
  test('demo#1 parseDgs and parseTon read decimal text with no float', () => {
    expect(parseDgs('0.5')).toBe(500_000_000n);
    expect(parseDgs('1.000000001')).toBe(1_000_000_001n);
    expect(parseDgs('12')).toBe(12n * UNIT);
    expect(parseTon('0.05')).toBe(50_000_000n);
    expect(parseDgs('9007199254740993.000000001')).toBe(9007199254740993n * UNIT + 1n);
  });

  test('demo#1 parseDgs and parseTon give null for other text', () => {
    ['1.0000000001', 'abc', '', '-1', '1.', '.5', ' 1', '1e3'].forEach((text) => {
      expect(parseDgs(text)).toBeNull();
      expect(parseTon(text)).toBeNull();
    });
  });

  test('demo#1 formatDgs shows at least 2 decimals', () => {
    expect(formatDgs(2_625_000_000n)).toBe('2.625');
    expect(formatDgs(UNIT)).toBe('1.00');
    expect(formatDgs(0n)).toBe('0.00');
    expect(formatDgs(1n)).toBe('0.000000001');
    expect(formatDgs(1_500_000_000n)).toBe('1.50');
  });

  test('demo#1 formatAmount gives the signed form with an ASCII hyphen-minus', () => {
    expect(formatAmount(UNIT)).toBe('+1.00');
    expect(formatAmount(-2n * UNIT)).toBe('-2.00');
    expect(formatAmount(0n)).toBe('0.00');
  });

  test('demo#12 null DGS gives a dash, and a DGS amount keeps its text', () => {
    expect(formatDgsOrDash(null)).toBe('—');
    expect(formatDgsOrDash(1_500_000_000n)).toBe('1.50');
  });

  test('demo#12 null TON gives a dash, and a TON amount keeps its text', () => {
    expect(formatTonOrDash(null, 2)).toBe('—');
    expect(formatTonOrDash(1_234_567_890n, 2)).toBe('1.23');
  });

  test('demo#1 formatTon shows a fixed number of decimals and cuts the rest', () => {
    expect(formatTon(10n * UNIT, 3)).toBe('10.000');
    expect(formatTon(1_234_567_890n, 2)).toBe('1.23');
    expect(formatTon(69_999_999n, 3)).toBe('0.069');
  });

  test('demo#6 formatClock shows hh:mm:ss in UTC', () => {
    expect(formatClock(0)).toBe('00:00:00');
    expect(formatClock(3661)).toBe('01:01:01');
    expect(formatClock(86_400 + 5)).toBe('00:00:05');
  });
});

describe('demo#1 the short address of the status bar', () => {
  test('demo#1 shortAddress keeps the workchain, the first 4 and the last 4 hex digits', () => {
    expect(shortAddress(`0:${'ab'.repeat(30)}12cd`)).toBe('0:abab…12cd');
  });

  test('demo#1 shortAddress keeps a short text as it is', () => {
    expect(shortAddress('0:00')).toBe('0:00');
  });
});

describe('demo#1 the label of a player', () => {
  const ADDRESS = `0:${'ab'.repeat(30)}12cd`;

  test('playerLabel gives the name', () => {
    expect(playerLabel(ADDRESS, new Map([[ADDRESS, 'Alice']]))).toBe('Alice');
  });

  test('playerLabel gives the short address with no name', () => {
    expect(playerLabel(ADDRESS, new Map())).toBe('0:abab…12cd');
  });
});
