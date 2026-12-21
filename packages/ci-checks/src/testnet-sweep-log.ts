import { Address } from '@ton/core';

import type { Destination } from './testnet-sweep-keys';
import type { Source } from './testnet-sweep-plan';

/** One transfer of the sent log, written before its send. Addresses are in the friendly testnet form. */
export interface SentEntry {
  readonly source: string;
  readonly seqno: number;
  /** The expiry time of the transfer, in Unix seconds. */
  readonly validUntil: number;
  readonly destinations: ReadonlyArray<{ readonly address: string; readonly amountTon: string }>;
}

export interface SentLogCheck {
  /** True when a send can pay a destination again. */
  readonly blocked: boolean;
  /** The note about the earlier sends, or `''` when the log holds no sent or pending transfer. */
  readonly note: string;
}

const MS_PER_SECOND = 1_000;

/** The path of the sent log of a plan: next to the plan, with a name that `*.local.json` ignores. */
export const sentLogPath = (planPath: string): string => `${planPath}.sent.local.json`;

/**
 * Reads the entries of a sent log.
 *
 * @param text - The text of the log, or `null` when no log exists.
 */
export const readSentLog = (text: string | null): SentEntry[] => {
  if (text === null) {
    return [];
  }
  const entries: unknown = JSON.parse(text);
  if (!Array.isArray(entries)) {
    throw new Error('The sent log is not a JSON list');
  }

  return entries as SentEntry[];
};

/**
 * Appends one entry to a sent log.
 *
 * @param text - The text of the log, or `null` when no log exists.
 * @param entry - The new entry.
 * @returns The new text of the log.
 */
export const addSentEntry = (text: string | null, entry: SentEntry): string => JSON.stringify([...readSentLog(text), entry], null, 2);

/**
 * Compares the sent log with the chain. A logged transfer was sent when the seqno of its source is now
 * higher than the logged seqno. It can still land when the seqno is unchanged and it has not expired.
 * A send is blocked while a transfer can still land, or while a paid destination is still in the plan.
 *
 * @param entries - The entries of the sent log.
 * @param sources - The old wallets with their seqno on chain now.
 * @param destinations - The destinations of the plan.
 * @param nowMs - The time now, in Unix ms.
 */
export const checkSentLog = (
  entries: readonly SentEntry[],
  sources: readonly Source[],
  destinations: readonly Destination[],
  nowMs: number,
): SentLogCheck => {
  const seqnoOf = (entry: SentEntry): number | undefined =>
    sources.find(({ address }) => address.equals(Address.parse(entry.source)))?.seqno;
  const sent = entries.filter((entry) => (seqnoOf(entry) ?? 0) > entry.seqno);
  const pending = entries.filter((entry) => seqnoOf(entry) === entry.seqno && nowMs / MS_PER_SECOND <= entry.validUntil);
  const inPlan = (address: string): boolean => destinations.some((destination) => destination.address.equals(Address.parse(address)));
  const paid = sent.flatMap(({ destinations: parts }) => parts);
  const lines = [
    ...paid.map(({ address, amountTon }) => `already paid: ${address}  ${amountTon} TON${inPlan(address) ? '  (still in the plan: remove it)' : ''}`),
    ...pending.map(({ source, seqno, validUntil }) => `the transfer of ${source} with seqno ${seqno} can still land until ${new Date(validUntil * MS_PER_SECOND).toISOString()}: wait, then run again`),
  ];

  return { blocked: pending.length > 0 || paid.some(({ address }) => inPlan(address)), note: lines.join('\n') };
};
