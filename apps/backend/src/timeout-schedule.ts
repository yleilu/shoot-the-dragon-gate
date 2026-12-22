import { Address, Cell } from '@ton/core';
import { Timeout } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import type { TonTransaction } from './ton-api';

// The rules of the Timeout scheduling of a table object (architecture.md, *Timeout scheduling*,
// *In-flight marker* and *Chain reads*). Each time is in Unix milliseconds.

/** While a browser is connected, the table object reads the chain about every 2 s. */
export const READ_INTERVAL_MS = 2_000;

/** While an in-flight marker exists, the table object looks for its transaction every 3 s. */
export const SEARCH_INTERVAL_MS = 3_000;

/**
 * The search time after the expiry time of a message: of a relayed message (*Chain reads*, time 2)
 * and of a Timeout in flight (the re-check time). The console shows `R3 MessageExpired` 10 s after the
 * expiry time (`demo.md` *Reactions*, the `EXPIRY_GRACE_MS` of the web). The last lookup at 7 s comes
 * 3 s before that, so a state message with its result can reach the browser before R3.
 */
export const SEARCH_GRACE_MS = 7_000;

/** After this number of failed Timeouts for one round id, the table object sends no Timeout for that round id. */
export const MAX_FAILED_TIMEOUTS = 3;

/** A Timeout that the table object sent and did not see on-chain yet. */
export interface InFlightMarker {
  readonly hash: string;
  readonly roundId: bigint;
  readonly seqno: number;
  readonly sentAt: number;
  /** The re-check time: 7 s after the expiry time of the message. */
  readonly recheckAt: number;
}

/** The marker as the table object stores it, with the time of its next search or re-check. */
export interface StoredMarker extends InFlightMarker {
  readonly searchAt: number;
}

/** The failed Timeouts of one round id. */
export interface FailedTimeouts {
  readonly roundId: bigint;
  readonly count: number;
  readonly lastExitCode: number;
}

/** The last Timeout to the table, for the maintainer field of the state messages. */
export interface LastTimeout {
  readonly roundId: bigint;
  readonly sentAt: number;
  readonly state: 'sent' | 'confirmed';
}

/** A failed Timeout that a read of the table found. */
export interface FailedTimeout {
  readonly lt: bigint;
  readonly roundId: bigint;
  readonly exitCode: number;
}

/** A later time for the deadline check of one turn deadline: the block time was before it, or a step failed. */
export interface DeadlineRetry {
  readonly deadlineMs: number;
  readonly at: number;
}

/**
 * Reads the round id of a Timeout body.
 *
 * @param body - The body of a message as a base64 BOC.
 * @returns The round id, or null when the body is no Timeout.
 */
export const timeoutRoundIdOf = (body: string): bigint | null => {
  try {
    return Timeout.fromSlice(Cell.fromBase64(body).beginParse()).roundId;
  } catch {
    return null;
  }
};

/**
 * Reads the round id of a Timeout from the maintainer. A Timeout from a different sender gives null,
 * so a player cannot stop or match the Timeouts of a round.
 *
 * @param transaction - The transaction of the table.
 * @param maintainer - The address of the maintainer wallet.
 * @returns The round id of the Timeout, or null for a different message or sender.
 */
export const maintainerTimeoutOf = (
  { inMessageSource, inMessageBody }: Pick<TonTransaction, 'inMessageSource' | 'inMessageBody'>,
  maintainer: Address
): bigint | null =>
  inMessageSource === null || inMessageBody === null || !Address.parse(inMessageSource).equals(maintainer)
    ? null
    : timeoutRoundIdOf(inMessageBody);

/**
 * Finds the failed Timeouts of the maintainer in the transactions of a table. A Timeout from a
 * different sender is not a failed Timeout, so a player cannot stop the Timeouts of a round.
 *
 * @param transactions - The transactions of the table.
 * @param maintainer - The address of the maintainer wallet.
 * @returns The lt, the round id and the exit code of each failed Timeout.
 */
export const failedTimeoutsOf = (transactions: readonly TonTransaction[], maintainer: Address): FailedTimeout[] =>
  transactions.flatMap((transaction) => {
    const roundId = transaction.exitCode === null ? null : maintainerTimeoutOf(transaction, maintainer);

    return roundId === null || transaction.exitCode === null ? [] : [{ lt: transaction.lt, roundId, exitCode: transaction.exitCode }];
  });

/**
 * Adds the failed Timeouts of the current round id to the count. A new round id starts the count at 0.
 *
 * @param failed - The stored count, or undefined before the first count.
 * @param roundId - The current round id.
 * @param found - The failed Timeouts that the last read found, each one time only.
 * @returns The count of the current round id.
 */
export const countFailedTimeouts = (
  failed: FailedTimeouts | undefined,
  roundId: bigint,
  found: readonly FailedTimeout[]
): FailedTimeouts =>
  found
    .filter((timeout) => timeout.roundId === roundId)
    .reduce<FailedTimeouts>(
      (count, { exitCode }) => ({ roundId, count: count.count + 1, lastExitCode: exitCode }),
      failed === undefined || failed.roundId !== roundId ? { roundId, count: 0, lastExitCode: 0 } : failed
    );

/**
 * True after 3 failed Timeouts for the current round id.
 *
 * @param failed - The stored count.
 * @param roundId - The current round id.
 */
export const timeoutsStopped = (failed: FailedTimeouts | undefined, roundId: bigint): boolean =>
  failed !== undefined && failed.roundId === roundId && failed.count >= MAX_FAILED_TIMEOUTS;

interface DeadlineInputs {
  readonly turnDeadlineMs: number | null;
  readonly marginMs: number;
  readonly retry: DeadlineRetry | undefined;
  readonly stopped: boolean;
}

/**
 * Gives the time of the deadline check: the turn deadline plus the alarm margin, or a later retry
 * time for the same turn deadline.
 *
 * @param inputs - The pending turn deadline, the alarm margin, the stored retry and the stop state.
 * @returns The time, or null when no turn deadline is pending or the Timeouts of the round stopped.
 */
export const deadlineCheckAt = ({ turnDeadlineMs, marginMs, retry, stopped }: DeadlineInputs): number | null => {
  if (turnDeadlineMs === null || stopped) {
    return null;
  }

  const at = turnDeadlineMs + marginMs;

  return retry !== undefined && retry.deadlineMs === turnDeadlineMs ? Math.max(at, retry.at) : at;
};

interface AlarmInputs {
  readonly now: number;
  /** The number of active WebSockets (architecture.md, *Idle connections*). */
  readonly browsers: number;
  /** The start time of the last read, or undefined before the first read. */
  readonly lastReadAt: number | undefined;
  readonly deadlineCheckAt: number | null;
  readonly marker: StoredMarker | undefined;
  /** The earliest grace end of a WebSocket with no activity report, or null. It is never in the past. */
  readonly graceEndAt?: number | null;
}

/**
 * The alarm rule (architecture.md, *Chain reads*): one alarm at the earliest of the next read for a
 * active browser (2 s after the last read), the next search or re-check of the in-flight marker, the deadline check
 * and the grace end of a WebSocket with no activity report. While a marker exists, the marker replaces the deadline check.
 *
 * @param inputs - The current time, the number of active browsers, the deadline check time, the marker and the grace end.
 * @returns The alarm time, or null for no alarm.
 */
export const nextAlarmAt = ({ now, browsers, lastReadAt, deadlineCheckAt: checkAt, marker, graceEndAt = null }: AlarmInputs): number | null => {
  const times = [
    browsers > 0 ? Math.max(now, (lastReadAt ?? now) + READ_INTERVAL_MS) : null,
    marker === undefined ? checkAt : marker.searchAt,
    graceEndAt
  ].filter((time) => time !== null);

  return times.length === 0 ? null : Math.min(...times);
};
