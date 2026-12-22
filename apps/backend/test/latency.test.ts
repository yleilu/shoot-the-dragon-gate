import { describe, expect, test } from 'vitest';
import { alarmMarginMs } from '../src/latency';

const DEFAULT_MARGIN_MS = 1_500;
const P95_EXTRA_MS = 500;

// Block lag samples of 100 ms, 200 ms ... in a mixed order, so the computation must sort them.
const lagSamples = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => ((index * 7) % count) * 100 + 100);

describe('latency stats', () => {
  test('architecture#3 with no latency sample the alarm margin is the default margin of 1.5 s', () => {
    expect(alarmMarginMs([])).toBe(DEFAULT_MARGIN_MS);
  });

  test('architecture#3 with 19 samples the margin is 1.5 s, and with 20 samples it is the p95 of the block lag plus 0.5 s', () => {
    // 20 samples of 100 ms to 2000 ms: the 95th percentile (nearest rank 19) is 1900 ms.
    expect(alarmMarginMs(lagSamples(19))).toBe(DEFAULT_MARGIN_MS);
    expect(alarmMarginMs(lagSamples(20))).toBe(1_900 + P95_EXTRA_MS);
  });

  test('architecture#3 with 100 samples the margin is the 95th sample in order plus 0.5 s', () => {
    expect(alarmMarginMs(lagSamples(100))).toBe(9_500 + P95_EXTRA_MS);
  });
});
