import { Cell } from '@ton/core';
import type { RefusedTransactionMessage, RemovedPredictionMessage, TableEventMessage } from '@stdg/backend-api';
import { errorName } from '@stdg/contracts-ts';
import { decodeEvent } from '../simulated/events';
import type { TableEvent } from '../simulated/events';
import { foldEventGroups } from '../simulated/table-view';
import type { PlayerNames } from '../simulated/table-view';
import type { HistoryEntry, RefusedResult, TableView } from '../types';

// The recent events and the refused transactions of the state messages of a table (`architecture.md`,
// *State message*). A state message holds only the last 50 events and the last 10 refused
// transactions, so the console keeps each one that it got: an entry of the round history and the
// refusal of an action then stay when the backend drops them.

const keyOf = ({ lt, body }: TableEventMessage): string => `${lt}:${body}`;

const byLt = (left: TableEventMessage, right: TableEventMessage): number => {
  const [a, b] = [BigInt(left.lt), BigInt(right.lt)];

  return a < b ? -1 : a > b ? 1 : 0;
};

/**
 * Adds the events of a state message to the kept events of a table. An event that the console kept
 * already adds no entry, but it takes the hash of the state message: the backend can give the relay
 * hash of an event after it sent the event (`architecture.md`, *State message*).
 *
 * @param kept - The kept events, in `lt` order.
 * @param incoming - The events of the state message.
 * @returns The kept events with the new ones, in `lt` order.
 */
export const withNewEvents = (kept: readonly TableEventMessage[], incoming: readonly TableEventMessage[]): readonly TableEventMessage[] => {
  const latest = new Map(incoming.map((event) => [keyOf(event), event]));
  const known = new Set(kept.map(keyOf));
  const added = incoming.filter((event) => !known.has(keyOf(event)));
  const rehashed = kept.map((event) => latest.get(keyOf(event)) ?? event);
  if (added.length === 0 && rehashed.every((event, index) => event.hash === kept[index]?.hash)) {
    return kept;
  }

  return [...rehashed, ...added].sort(byLt);
};

/**
 * Adds the refused transactions of a state message to the kept refusals of a table, by the hash of
 * the message of each transaction.
 *
 * @param kept - The kept refusals by message hash.
 * @param incoming - The refused transactions of the state message.
 * @returns The kept refusals with the new ones.
 */
export const withRefusals = (
  kept: ReadonlyMap<string, RefusedResult>,
  incoming: readonly RefusedTransactionMessage[],
): ReadonlyMap<string, RefusedResult> =>
  incoming.length === 0
    ? kept
    : new Map([...kept, ...incoming.map(({ hash, exitCode }): [string, RefusedResult] => [hash, { ok: false, exitCode, name: errorName(exitCode) }])]);

const decodeBody = (body: string): TableEvent | null => decodeEvent(Cell.fromBase64(body).beginParse());

// The events of each transaction, in `lt` order. A RoundEnded whose RoundStarted is not in the list
// has no gates, so it gives no entry: its RoundStarted dropped from the recent events before the
// console got it.
const transactionGroups = (events: readonly TableEventMessage[]): readonly (readonly TableEvent[])[] => {
  const started = new Set<bigint>();
  const groups = new Map<string, TableEvent[]>();
  events.forEach(({ lt, body }) => {
    const event = decodeBody(body);
    if (event === null || (event.$ === 'RoundEnded' && !started.has(event.roundId))) {
      return;
    }
    if (event.$ === 'RoundStarted') {
      started.add(event.roundId);
    }
    groups.set(lt, [...(groups.get(lt) ?? []), event]);
  });

  return [...groups.values()];
};

/**
 * The round history of a table from its kept events (`demo.md` *Round area*), newest first. A table
 * with no config has no history.
 *
 * @param view - The table view of the last state message, with no history.
 * @param events - The kept events of the table, in `lt` order.
 * @param names - The player names by raw address.
 */
export const historyOf = (view: TableView, events: readonly TableEventMessage[], names: PlayerNames): readonly HistoryEntry[] =>
  view.config === null ? [] : foldEventGroups({ ...view, history: [], turn: null }, transactionGroups(events), names).history;

/** A removed prediction that the console kept, with the place where it read it (demo.md *Predictions*). */
export interface KeptRemoval extends RemovedPredictionMessage {
  /** The count of this removal among the kept removals, from 1. */
  readonly order: number;
  /** The `seq` of the newest history entry when the console read the removal. */
  readonly afterSeq: number;
  /** True for a removal of the first state message of the table. */
  readonly initial: boolean;
}

const removalKey = ({ kind, roundId, hash }: RemovedPredictionMessage): string => `${kind}:${roundId}:${hash}`;

/**
 * Adds the removed predictions of a state message to the kept removals of a table. A state message
 * holds only the last 10, so the console keeps each one that it got. A known removal adds nothing.
 *
 * @param kept - The kept removals, oldest first.
 * @param incoming - The removed predictions of the state message.
 * @param afterSeq - The `seq` of the newest history entry before the state message, 0 for none.
 * @param initial - True for the first state message of the table.
 * @returns The kept removals with the new ones, oldest first.
 */
export const withRemovedPredictions = (
  kept: readonly KeptRemoval[],
  incoming: readonly RemovedPredictionMessage[],
  afterSeq: number,
  initial: boolean,
): readonly KeptRemoval[] => {
  const known = new Set(kept.map(removalKey));
  const added = incoming.filter((removal) => {
    const key = removalKey(removal);

    return !known.has(key) && known.add(key);
  });

  return added.length === 0 ? kept : [...kept, ...added.map((removal, index) => ({ ...removal, order: kept.length + index + 1, afterSeq, initial }))];
};
