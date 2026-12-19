import type { HistoryEntry, MaintainerStatus, Outcome, TurnView } from '../chain/types';

/** The state of the Timeout overlay of the on-turn card (demo.md *On-turn card*, **Timeout overlay**). */
export type OverlayState = 'none' | 'waiting' | 'stuck' | 'timedOut';

const NOTICE_LABELS: Readonly<Partial<Record<Outcome, string>>> = {
  adjacent: 'No move, next round',
  timeout: 'Timed out, next round',
};

/**
 * The oldest ended round that the on-turn card must show until a click: a round with adjacent
 * gates or a Timeout, with a round id above the last acknowledged round id.
 *
 * @param history - The round history of the table, newest first.
 * @param acked - The last round id that the tester acknowledged.
 * @returns The round of the notice, or `null` when no notice waits.
 */
export const pendingNotice = (history: readonly HistoryEntry[], acked: bigint): HistoryEntry | null =>
  history.filter(({ outcome, roundId }) => NOTICE_LABELS[outcome] !== undefined && roundId > acked).at(-1) ?? null;

/**
 * The state of the Timeout overlay. A Timeout notice gives `timedOut`. An expired turn gives
 * `stuck` when the maintainer cannot pay for the Timeout, else `waiting`.
 *
 * @param turn - The turn on the chain, or `null`.
 * @param chainTime - The chain time in Unix seconds.
 * @param maintainer - The maintainer status.
 * @param notice - The notice of `pendingNotice`.
 * @returns The overlay state.
 */
export const overlayState = (
  turn: TurnView | null,
  chainTime: number,
  maintainer: MaintainerStatus,
  notice: HistoryEntry | null,
): OverlayState => {
  if (notice !== null && notice.outcome === 'timeout') {
    return 'timedOut';
  }
  if (turn === null || chainTime < turn.deadline) {
    return 'none';
  }

  return maintainer.state === 'too low' ? 'stuck' : 'waiting';
};

/** The label of the button that acknowledges a notice, or `null` with no notice. */
export const waitLabel = (notice: HistoryEntry | null): string | null =>
  notice === null ? null : (NOTICE_LABELS[notice.outcome] ?? null);
