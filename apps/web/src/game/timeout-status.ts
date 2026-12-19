import type { LastTimeout, TurnView } from '../chain/types';
import { formatClock } from './format';

/** The current turn value of the status bar: the Timeout deadline of a waiting turn, or "no turn". */
export const timeoutStateText = (turn: TurnView | null): string =>
  turn === null ? 'no turn' : `Timeout due at ${formatClock(turn.deadline)}`;

/** The last Timeout value of the status bar: "none", or the state with its round id. */
export const lastTimeoutText = (lastTimeout: LastTimeout | null): string =>
  lastTimeout === null ? 'none' : `${lastTimeout.state} · round ${lastTimeout.roundId}`;
