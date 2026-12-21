// The latency stats of a table object (architecture.md, *Latency stats*).

/** The alarm margin until 20 samples of the block lag exist. */
export const DEFAULT_ALARM_MARGIN_MS = 1_500;

/** The number of block lag samples that the 95th percentile needs. */
export const MIN_LAG_SAMPLES = 20;

/** The time that the alarm margin adds to the 95th percentile of the block lag. */
const P95_EXTRA_MS = 500;

const P95 = 0.95;

/**
 * Gives the alarm margin from the block lag samples. Each computed time is a finite number, also with
 * no sample.
 *
 * @param samples - The block lag samples in milliseconds, in any order.
 * @returns 1500 below 20 samples, else the 95th percentile (nearest rank) of the samples plus 500.
 */
export const alarmMarginMs = (samples: readonly number[]): number => {
  if (samples.length < MIN_LAG_SAMPLES) {
    return DEFAULT_ALARM_MARGIN_MS;
  }

  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(P95 * sorted.length) - 1] + P95_EXTRA_MS;
};
