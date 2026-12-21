import { Address } from '@ton/core';
import { isCopyEvent } from './table-fold';
import type { RefusedTransactionMessage, TableEventMessage } from '@stdg/backend-api';
import type { TonTransaction } from './ton-api';

// The recent events and the refused transactions of a table (architecture.md, *State message*). The
// table object stores them with its copy, so each value is structured-clone data.

/** The most recent events of a state message. An older event drops. */
export const MAX_EVENTS = 50;
/** The most refused transactions of a state message. An older one drops. */
export const MAX_REFUSED = 10;
// The most pairs of a message hash and a relay hash that the table object keeps. Provisional, not
// measured: more than the 50 events and the 10 refused transactions of one state message.
const MAX_RELAY_HASHES = 64;

/** An event or a refused transaction with the lt of its transaction. */
type WithLt<T> = T & { readonly lt: bigint };

/** The recent events and refused transactions of a table, and the relay hash of each relayed message. */
export interface Recent {
  readonly events: readonly WithLt<Omit<TableEventMessage, 'lt'>>[];
  readonly refused: readonly WithLt<RefusedTransactionMessage>[];
  /** Pairs of the hash of the incoming message of a table transaction and the hash that the relay returned. */
  readonly relayHashes: readonly (readonly [string, string])[];
}

/** No event, no refused transaction and no relay hash. */
export const EMPTY_RECENT: Recent = { events: [], refused: [], relayHashes: [] };

/** A message hash and the hash that the relay returned for it, from the trace search of a relayed message. */
export interface RelayHash {
  readonly messageHash: string;
  readonly relayHash: string;
}

/** A failed transaction on the trace of a relayed message before the table, as a refused transaction of the table. */
export type TraceRefusal = WithLt<RefusedTransactionMessage>;

const relayHashOf = (recent: Recent, hash: string): string => recent.relayHashes.find(([message]) => message === hash)?.[1] ?? hash;

/**
 * Adds the events and the refused transactions of new transactions of the table, in `lt` order, and
 * keeps the last 50 events and the last 10 refused transactions. A refused transaction is a failed
 * transaction whose sender is not the maintainer wallet and not GameLobby (`architecture.md`, *Terms*).
 *
 * @param recent - The stored recent values.
 * @param transactions - The new transactions, each one time only.
 * @param excludedSenders - The maintainer wallet and GameLobby.
 * @returns The new recent values.
 */
export const withTransactions = (recent: Recent, transactions: readonly TonTransaction[], excludedSenders: readonly Address[]): Recent => {
  const sorted = [...transactions].sort((a, b) => (a.lt < b.lt ? -1 : a.lt > b.lt ? 1 : 0));
  const hashOf = ({ inMessageHash, hash }: TonTransaction): string => relayHashOf(recent, inMessageHash ?? hash);
  const events = sorted.flatMap((transaction) =>
    transaction.events.filter(isCopyEvent).map((body) => ({ lt: transaction.lt, hash: hashOf(transaction), body }))
  );
  const refused = sorted.flatMap((transaction) => {
    const { exitCode, inMessageSource, lt } = transaction;
    if (exitCode === null || inMessageSource === null) {
      return [];
    }

    const sender = Address.parse(inMessageSource);

    return excludedSenders.some((address) => address.equals(sender)) ? [] : [{ lt, sender: sender.toRawString(), exitCode, hash: hashOf(transaction) }];
  });

  return {
    events: [...recent.events, ...events].slice(-MAX_EVENTS),
    refused: [...recent.refused, ...refused].slice(-MAX_REFUSED),
    relayHashes: recent.relayHashes
  };
};

/**
 * Keeps the relay hash of each relayed message whose table transaction the trace search found, and
 * gives that hash to each stored event and refused transaction of that message.
 *
 * @param recent - The stored recent values.
 * @param found - The message hash and the relay hash of each found table transaction.
 * @returns The new recent values.
 */
export const withRelayHashes = (recent: Recent, found: readonly RelayHash[]): Recent => {
  const relayed = new Map(found.map(({ messageHash, relayHash }) => [messageHash, relayHash]));
  const rehash = <T extends { readonly hash: string }>(entry: T): T => ({ ...entry, hash: relayed.get(entry.hash) ?? entry.hash });

  return {
    events: recent.events.map(rehash),
    refused: recent.refused.map(rehash),
    relayHashes: [...recent.relayHashes, ...found.map(({ messageHash, relayHash }) => [messageHash, relayHash] as const)].slice(-MAX_RELAY_HASHES)
  };
};

/**
 * Adds the failed transactions before the table that the trace search found (architecture.md,
 * *Chain reads*, time 2), and keeps the last 10 refused transactions. The read of the table never
 * gets such a transaction, so each one comes one time only.
 *
 * @param recent - The stored recent values.
 * @param refusals - Each failed transaction before the table, with the player wallet as sender and the relay hash.
 * @returns The new recent values.
 */
export const withTraceRefusals = (recent: Recent, refusals: readonly TraceRefusal[]): Recent => ({
  ...recent,
  refused: [...recent.refused, ...refusals].slice(-MAX_REFUSED)
});

/**
 * The recent events and the refused transactions of a state message.
 *
 * @param recent - The stored recent values.
 * @returns The events with the lt as decimal text, and the refused transactions with no lt.
 */
export const recentMessageOf = ({ events, refused }: Recent): { events: TableEventMessage[]; refused: RefusedTransactionMessage[] } => ({
  events: events.map(({ lt, hash, body }) => ({ lt: lt.toString(), hash, body })),
  refused: refused.map(({ sender, exitCode, hash }) => ({ sender, exitCode, hash }))
});
