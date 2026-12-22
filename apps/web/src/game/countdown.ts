import type { TurnView } from '../chain/types';

/** The turn countdown of one turn on one chain time (demo.md *Terms*, **Turn countdown**). */
export interface Countdown {
  /** The whole seconds from the chain time to the turn deadline. 0 at and after the deadline. */
  readonly seconds: number;
  /** True at and after the turn deadline. */
  readonly expired: boolean;
  /** True when the table channel is offline, so `seconds` is an upper bound. */
  readonly stale: boolean;
  /** True for the estimated countdown of a predicted turn (demo.md *Predictions*, **Estimated deadline**). */
  readonly estimated: boolean;
}

/**
 * The one source of the turn countdown.
 *
 * @param turn - The turn on the chain, or `null`.
 * @param chainTime - The chain time in Unix seconds.
 * @param stale - True when the table channel is offline.
 * @returns The countdown, or `null` when no turn waits.
 */
export const turnCountdown = (turn: TurnView | null, chainTime: number, stale: boolean): Countdown | null =>
  turn === null ? null : { seconds: Math.max(0, turn.deadline - chainTime), expired: chainTime >= turn.deadline, stale, estimated: false };

/**
 * The estimated countdown of a predicted turn, to the estimated deadline. It never expires and never shows less than 0.
 *
 * @param deadline - The estimated deadline in Unix seconds.
 * @param chainTime - The chain time in Unix seconds.
 * @param stale - True when the table channel is offline.
 */
export const estimatedCountdown = (deadline: number, chainTime: number, stale: boolean): Countdown => ({
  seconds: Math.max(0, deadline - chainTime),
  expired: false,
  stale,
  estimated: true,
});

/**
 * The text of a countdown: "<s> s left", "≤ <s> s left" when stale, or "≈ <s> s left" when estimated, also while stale.
 * It is not for an expired countdown.
 */
export const countdownText = ({ seconds, stale, estimated }: Countdown): string =>
  estimated ? `≈ ${seconds} s left` : `${stale ? '≤ ' : ''}${seconds} s left`;
