import { describe, expect, test } from 'bun:test';
import { Address, toNano } from '@ton/core';

import { addSentEntry, checkSentLog, readSentLog, sentLogPath } from './testnet-sweep-log';
import type { SentEntry } from './testnet-sweep-log';
import type { Source } from './testnet-sweep-plan';

const addressOf = (n: number): Address => new Address(0, Buffer.alloc(32, n));
const friendly = (address: Address): string => address.toString({ testOnly: true, bounceable: false });
const SOURCE = addressOf(1);
const PAID = addressOf(101);
const OTHER = addressOf(102);
const source = (seqno: number): Source => ({ name: 'maintainer', address: SOURCE, balance: toNano('1'), seqno, active: true });
const ENTRY: SentEntry = { source: friendly(SOURCE), seqno: 5, validUntil: 1_000, destinations: [{ address: friendly(PAID), amountTon: '3' }] };
const NOW_AFTER_EXPIRY_MS = 1_001_000;
const NOW_BEFORE_EXPIRY_MS = 999_000;

describe('testnet sweep sent log', () => {
  test('sentLogPath puts the log next to the plan, with a name that git ignores', () => {
    expect(sentLogPath('a/plan.local.json')).toBe('a/plan.local.json.sent.local.json');
  });

  test('addSentEntry appends an entry, and readSentLog reads each entry back', () => {
    const second = { ...ENTRY, seqno: 6 };

    expect(readSentLog(addSentEntry(addSentEntry(null, ENTRY), second))).toEqual([ENTRY, second]);
    expect(readSentLog(null)).toEqual([]);
  });

  test('checkSentLog blocks a send when a source sent its logged seqno and a paid destination is still in the plan', () => {
    const check = checkSentLog([ENTRY], [source(6)], [{ address: PAID, amount: toNano('3') }], NOW_AFTER_EXPIRY_MS);

    expect(check.blocked).toBe(true);
    expect(check.note).toContain(friendly(PAID));
    expect(check.note).toContain('3 TON');
    expect(check.note).toContain('remove');
  });

  test('checkSentLog allows a send when the paid destinations are no longer in the plan, and still names them', () => {
    const check = checkSentLog([ENTRY], [source(6)], [{ address: OTHER, amount: toNano('1') }], NOW_AFTER_EXPIRY_MS);

    expect(check.blocked).toBe(false);
    expect(check.note).toContain(friendly(PAID));
  });

  test('checkSentLog allows a send when the logged transfer did not land: the seqno is unchanged after its expiry', () => {
    const check = checkSentLog([ENTRY], [source(5)], [{ address: PAID, amount: toNano('3') }], NOW_AFTER_EXPIRY_MS);

    expect(check).toEqual({ blocked: false, note: '' });
  });

  test('checkSentLog blocks a send while a logged transfer can still land: the seqno is unchanged before its expiry', () => {
    const check = checkSentLog([ENTRY], [source(5)], [{ address: OTHER, amount: toNano('1') }], NOW_BEFORE_EXPIRY_MS);

    expect(check.blocked).toBe(true);
    expect(check.note).toContain('can still land');
  });
});
