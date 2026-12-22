import type { HistoryEntry, MaintainerStatus, Mode, PredictedMessageView, RemovalEntry, RoundEntry, TurnView } from '../chain/types';

/** The state of the Timeout overlay of the on-turn card (demo.md *On-turn card*, **Timeout overlay**). */
export type OverlayState = 'none' | 'waiting' | 'stuck' | 'timedOut';

/**
 * A waiting screen (demo.md *Terms*): a round with adjacent gates, a Timeout, or a seat removal at
 * a turn start. Each one waits for a click of the tester.
 */
export type WaitingScreen = RoundEntry | RemovalEntry;

/** The label of the button of the "Timed out" overlay. */
export const TIMEOUT_LABEL = 'Timed out, next round';

const ROUND_LABELS: Readonly<Partial<Record<RoundEntry['outcome'], string>>> = {
  adjacent: 'No move, next round',
  timeout: TIMEOUT_LABEL,
};

const REMOVAL_LABEL = 'Seat removed, next round';

// A Timeout round of an acknowledged predicted Timeout waits for no second click (demo.md *Predictions*, **Predicted Timeout**).
const isWaitingScreen = (entry: HistoryEntry, ackedRounds: ReadonlySet<bigint>): entry is WaitingScreen => {
  if (entry.kind === 'round') {
    return ROUND_LABELS[entry.outcome] !== undefined && !(entry.outcome === 'timeout' && ackedRounds.has(entry.roundId));
  }

  return entry.kind === 'removal' && entry.reason === 'shortTurn';
};

/**
 * The waiting screens after the entry `acked`, oldest first (the `lt` order of their events).
 *
 * @param history - The round history of the table, newest first.
 * @param acked - The `seq` of the last entry that the tester acknowledged.
 * @param ackedRounds - The round ids of the predicted Timeouts that the tester acknowledged.
 */
const waitingScreens = (history: readonly HistoryEntry[], acked: number, ackedRounds: ReadonlySet<bigint>): WaitingScreen[] =>
  history.filter((entry): entry is WaitingScreen => isWaitingScreen(entry, ackedRounds) && entry.seq > acked).reverse();

/**
 * The oldest waiting screen that the on-turn card must show until a click.
 *
 * @param history - The round history of the table, newest first.
 * @param acked - The `seq` of the last entry that the tester acknowledged.
 * @param ackedRounds - The round ids of the predicted Timeouts that the tester acknowledged.
 * @returns The screen, or `null` when no screen waits.
 */
export const pendingNotice = (history: readonly HistoryEntry[], acked: number, ackedRounds: ReadonlySet<bigint>): WaitingScreen | null =>
  waitingScreens(history, acked, ackedRounds)[0] ?? null;

/**
 * The state of the Timeout overlay (demo.md *On-turn card*, **Timeout overlay**). A Timeout notice
 * gives `timedOut`. Each other notice gives `none`: a waiting screen never gets the overlay of a
 * different turn. On the turn screen, a predicted Timeout of that turn gives `timedOut`, also before
 * the turn deadline (demo.md *Predictions*, **Predicted Timeout**). Else an expired turn gives `stuck` when the maintainer sends no
 * Timeout (state too low, or the state Timeout failing of the table), else `waiting`.
 *
 * @param turn - The confirmed turn that the card shows, or `null`: a predicted turn has no overlay.
 * @param chainTime - The chain time in Unix seconds.
 * @param maintainer - The maintainer status.
 * @param timeoutFailing - The state Timeout failing of the table, or `null`.
 * @param notice - The notice of `pendingNotice`.
 * @param predicted - The predicted Timeout of the turn screen that the tester did not acknowledge, or `null`.
 * @returns The overlay state.
 */
export const overlayState = (
  turn: TurnView | null,
  chainTime: number,
  maintainer: MaintainerStatus,
  timeoutFailing: { readonly exitCode: number } | null,
  notice: WaitingScreen | null,
  predicted: PredictedMessageView | null,
): OverlayState => {
  if (notice !== null) {
    return notice.kind === 'round' && notice.outcome === 'timeout' ? 'timedOut' : 'none';
  }
  if (predicted !== null) {
    return 'timedOut';
  }
  if (turn === null || chainTime < turn.deadline) {
    return 'none';
  }

  return maintainer.state === 'too low' || timeoutFailing !== null ? 'stuck' : 'waiting';
};

/** The label of the button that acknowledges a notice, or `null` with no notice. */
export const waitLabel = (notice: WaitingScreen | null): string | null => {
  if (notice === null) {
    return null;
  }

  return notice.kind === 'removal' ? REMOVAL_LABEL : (ROUND_LABELS[notice.outcome] ?? null);
};

/** The values of the lag line (demo.md *On-turn card*, **Lag line**). */
export interface LagLine {
  /** The round id of the current round on the chain. */
  readonly roundId: bigint;
  /** The number of waiting screens after the shown screen. */
  readonly left: number;
}

/**
 * The lag line of the on-turn card.
 *
 * @param history - The round history of the table, newest first.
 * @param acked - The `seq` of the last entry that the tester acknowledged.
 * @param roundId - The round id of the current round on the chain.
 * @param ackedRounds - The round ids of the predicted Timeouts that the tester acknowledged.
 * @returns The lag line, or `null` when no waiting screen waits after the shown screen.
 */
export const lagLine = (history: readonly HistoryEntry[], acked: number, roundId: bigint, ackedRounds: ReadonlySet<bigint>): LagLine | null => {
  const left = waitingScreens(history, acked, ackedRounds).length - 1;

  return left < 1 ? null : { roundId, left };
};

/** The text of the lag line: "Chain is at round <N>, <K> screens left". */
export const lagText = ({ roundId, left }: LagLine): string =>
  `Chain is at round ${roundId}, ${left} ${left === 1 ? 'screen' : 'screens'} left`;

/**
 * The Timeout sentence of the Next step line (demo.md *Round area*, rule 2).
 *
 * @param mode - The mode of the console.
 * @param maintainer - The maintainer status.
 * @param timeoutFailing - The state Timeout failing of the table, or `null`.
 */
export const timeoutSentence = (
  mode: Mode,
  maintainer: MaintainerStatus,
  timeoutFailing: { readonly exitCode: number } | null,
): string => {
  if (maintainer.state === 'too low') {
    return mode === 'simulated'
      ? 'The maintainer TON is too low. Press "Faucet +10 TON" in the status bar.'
      : 'The maintainer TON is too low, so no Timeout comes. The backend operator must fund the maintainer wallet.';
  }
  if (mode === 'testnet' && timeoutFailing !== null) {
    return `The Timeouts of this round fail with exit code ${timeoutFailing.exitCode}. Report it as a defect, with the code.`;
  }

  return 'Wait for the Timeout. The maintainer sends it.';
};

/** The reason text of the Stuck state of the Timeout overlay. It is the Timeout sentence of the Next step line. */
export const stuckText = timeoutSentence;
