import type { TurnView } from '../chain/types';

/** The turn countdown of one turn on one chain time (demo.md *Terms*, **Turn countdown**). */
export interface Countdown {
  /** The whole seconds from the chain time to the turn deadline. 0 at and after the deadline. */
  readonly seconds: number;
  /** True at and after the turn deadline. */
  readonly expired: boolean;
  /** True when the table channel is offline, so `seconds` is an upper bound. */
  readonly stale: boolean;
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
  turn === null ? null : { seconds: Math.max(0, turn.deadline - chainTime), expired: chainTime >= turn.deadline, stale };

/** The text of a countdown: "<s> s left", or "≤ <s> s left" when stale. It is not for an expired countdown. */
export const countdownText = ({ seconds, stale }: Countdown): string => `${stale ? '≤ ' : ''}${seconds} s left`;
