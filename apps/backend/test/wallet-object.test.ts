// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Cell, loadMessage, loadOutList } from '@ton/core';
import { Timeout } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { reset } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { maintainerWalletOf, WALLET_OBJECT_NAME } from '../src/wallet-object';
import { FAKE_START_MS, useFakeClock } from './fake-clock';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf } from './sockets';
import type { FakeTonApi } from './fake-ton-api';

const { wallet: maintainerWallet } = maintainerWalletOf(env.MAINTAINER_SECRET_KEY);
const MAINTAINER = maintainerWallet.address.toRawString();
const TABLE_A = addressOf(0xa1).toRawString();
const TABLE_B = addressOf(0xb2).toRawString();
const TIMEOUT_VALUE = 50_000_000n;
// The requests of a send that waits: the account state read, the first seqno read and, after one
// wait, the second seqno read.
const WAITING_READS = 3;
const EXPIRY_MS = 60_000;

interface SentMessage {
  readonly seqno: number;
  /** The `valid_until` field of the signed message, in Unix seconds. */
  readonly validUntil: number;
  readonly to: string;
  readonly value: bigint;
  readonly roundId: bigint;
}

// Reads the signed fields of a v5r1 external message and its one internal message.
const sentMessageOf = (boc: string): SentMessage => {
  const body = loadMessage(Cell.fromBase64(boc).beginParse()).body.beginParse();
  body.skip(64);
  const validUntil = body.loadUint(32);
  const seqno = body.loadUint(32);
  body.loadBit();
  const [action] = loadOutList(body.loadRef().beginParse());
  if (action === undefined || action.type !== 'sendMsg' || action.outMsg.info.type !== 'internal') {
    throw new Error('Expected one internal message');
  }

  const { dest, value } = action.outMsg.info;

  return {
    seqno,
    validUntil,
    to: dest.toRawString(),
    value: value.coins,
    roundId: Timeout.fromSlice(action.outMsg.body.beginParse()).roundId
  };
};

// The longest wait for a condition of the fake TON API: a few seqno reads, inside the 5 s test timeout of vitest.
const CONDITION_LIMIT_MS = 4_000;
const CONDITION_CHECK_MS = 20;

// Waits until `condition` holds. It uses the real `setTimeout`, so the fake clock does not move
// (`vi.waitFor` moves the fake clock at each check).
const until = async (condition: () => boolean): Promise<void> => {
  const startedAt = performance.now();
  while (!condition()) {
    if (performance.now() - startedAt > CONDITION_LIMIT_MS) {
      throw new Error(`The condition did not hold in ${CONDITION_LIMIT_MS} ms`);
    }

    await new Promise((resolve) => setTimeout(resolve, CONDITION_CHECK_MS));
  }
};

const sentMessages = (fake: FakeTonApi): SentMessage[] => fake.sentBocs.map(sentMessageOf);

// `exports` gives a typed namespace of the own Durable Object class. `env.WALLET` has no class type.
const wallet = () => exports.WalletObject.getByName(WALLET_OBJECT_NAME);

const sendTimeout = (table: string, roundId: bigint) => wallet().sendTimeout({ table, roundId, value: TIMEOUT_VALUE });

describe('wallet object', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    fake.seqnos.set(MAINTAINER, 0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('architecture#2 two table objects request a Timeout at the same time through one wallet object, and the two messages carry different seqnos', async () => {
    const first = sendTimeout(TABLE_A, 7n);
    const second = sendTimeout(TABLE_B, 9n);
    await until(() => fake.sentBocs.length >= 1);
    fake.seqnos.set(MAINTAINER, 1);
    const results = await Promise.all([first, second]);

    expect(results.map(({ seqno }) => seqno).sort()).toEqual([0, 1]);
    expect(sentMessages(fake)).toEqual([
      expect.objectContaining({ seqno: 0, to: TABLE_A, value: TIMEOUT_VALUE, roundId: 7n }),
      expect.objectContaining({ seqno: 1, to: TABLE_B, value: TIMEOUT_VALUE, roundId: 9n })
    ]);
    expect(results.map(({ hash }) => hash)).toEqual(['fake-hash-1', 'fake-hash-2']);
  });

  test('architecture#2 two sendTimeout calls whose seqno reads answer at the same time never sign the same seqno', async () => {
    fake.releaseSeqnoReadsTogether(2);
    const first = sendTimeout(TABLE_A, 7n);
    const second = sendTimeout(TABLE_B, 9n);
    await until(() => fake.sentBocs.length >= 1);
    fake.seqnos.set(MAINTAINER, 1);
    await Promise.all([first, second]);

    expect(sentMessages(fake).map(({ seqno }) => seqno)).toEqual([0, 1]);
  });

  test('architecture#2 the expiry time of each signed message is 60 s after the signing', async () => {
    useFakeClock(FAKE_START_MS);
    const first = await sendTimeout(TABLE_A, 1n);
    fake.seqnos.set(MAINTAINER, 1);
    vi.setSystemTime(FAKE_START_MS + 5_000);
    const second = await sendTimeout(TABLE_B, 2n);

    expect([first, second].map(({ sentAt, expiresAt }) => ({ sentAt, expiresAt }))).toEqual([
      { sentAt: FAKE_START_MS, expiresAt: FAKE_START_MS + EXPIRY_MS },
      { sentAt: FAKE_START_MS + 5_000, expiresAt: FAKE_START_MS + 5_000 + EXPIRY_MS }
    ]);
    expect(sentMessages(fake).map(({ validUntil }) => validUntil)).toEqual([
      (FAKE_START_MS + EXPIRY_MS) / 1000,
      (FAKE_START_MS + 5_000 + EXPIRY_MS) / 1000
    ]);
  });

  test('architecture#2 the wallet object sends the next message only after the chain seqno increases or the expiry time passes', async () => {
    useFakeClock(FAKE_START_MS);
    const first = await sendTimeout(TABLE_A, 1n);
    const readsBefore = fake.requestCount;
    const afterExpiry = sendTimeout(TABLE_B, 2n);
    // The account state read and two seqno reads with no send: the wallet object waits while the seqno
    // and the clock stay.
    await until(() => fake.requestCount >= readsBefore + WAITING_READS);

    expect(fake.sentBocs).toHaveLength(1);

    vi.setSystemTime(first.expiresAt);
    const second = await afterExpiry;

    // The chain seqno did not increase, so the message after the expiry time uses the same seqno.
    expect(second).toMatchObject({ seqno: first.seqno, sentAt: first.expiresAt });

    const readsAfterExpiry = fake.requestCount;
    const afterSeqno = sendTimeout(TABLE_A, 3n);
    await until(() => fake.requestCount >= readsAfterExpiry + WAITING_READS);

    expect(fake.sentBocs).toHaveLength(2);

    fake.seqnos.set(MAINTAINER, 1);

    expect(await afterSeqno).toMatchObject({ seqno: 1, sentAt: first.expiresAt });
    expect(sentMessages(fake).map(({ seqno }) => seqno)).toEqual([0, 0, 1]);
  });

  test('architecture#2 two Timeouts from two tables give a Timeout count of 2 with no request for the count', async () => {
    useFakeClock(FAKE_START_MS);

    expect(await wallet().stats()).toEqual({ timeoutCount: 0, lastTimeout: null });

    await sendTimeout(TABLE_A, 4n);
    fake.seqnos.set(MAINTAINER, 1);
    vi.setSystemTime(FAKE_START_MS + 1_000);
    await sendTimeout(TABLE_B, 5n);
    const requestsBefore = fake.requestCount;
    const stats = await wallet().stats();

    expect(stats).toEqual({
      timeoutCount: 2,
      lastTimeout: { table: TABLE_B, roundId: 5n, sentAt: FAKE_START_MS + 1_000 }
    });
    expect(fake.requestCount).toBe(requestsBefore);
  });

  test('architecture#2 a failed send counts no Timeout, and the next send waits until the expiry time of the failed message', async () => {
    useFakeClock(FAKE_START_MS);
    fake.failSends = true;
    const failed = await sendTimeout(TABLE_A, 1n).catch((error: unknown) => String(error));

    expect(failed).toContain('TON HTTP API answered 500');
    expect(await wallet().stats()).toEqual({ timeoutCount: 0, lastTimeout: null });

    fake.failSends = false;
    const readsBefore = fake.requestCount;
    const next = sendTimeout(TABLE_B, 2n);
    await until(() => fake.requestCount >= readsBefore + WAITING_READS);

    expect(fake.sentBocs).toHaveLength(0);

    vi.setSystemTime(FAKE_START_MS + EXPIRY_MS);

    expect(await next).toMatchObject({ seqno: 0, sentAt: FAKE_START_MS + EXPIRY_MS });
    expect(await wallet().stats()).toMatchObject({ timeoutCount: 1 });
  });

  test('architecture#2 a message of the maintainer wallet carries the v5r1 state init only while the wallet account is not active', async () => {
    await sendTimeout(TABLE_A, 1n);
    fake.accounts.set(MAINTAINER, { status: 'active', balance: 1_000_000_000n, code: null, data: null });
    fake.seqnos.set(MAINTAINER, 1);
    await sendTimeout(TABLE_B, 2n);
    const initHashes = fake.sentBocs.map((boc) => {
      const { init } = loadMessage(Cell.fromBase64(boc).beginParse());
      if (init === undefined || init === null) {
        return null;
      }

      return { code: init.code?.hash().toString('hex'), data: init.data?.hash().toString('hex') };
    });

    expect(initHashes).toEqual([
      { code: maintainerWallet.init.code.hash().toString('hex'), data: maintainerWallet.init.data.hash().toString('hex') },
      null
    ]);
  });
});
