// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { minTon } from '@stdg/contracts-ts/src/fees';
import { Pass, Timeout, UpkeepState } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { maintainerTimeoutOf } from '../src/timeout-schedule';
import { maintainerWalletOf } from '../src/wallet-object';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock } from './fake-clock';
import { addTableTransaction, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { sentMessageOf, sentMessages } from './sent-message';
import { addressOf, closeSockets, openTableSocket } from './sockets';
import { until } from './until';
import type { Cell } from '@ton/core';
import type { TonTransaction } from '../src/ton-api';
import type { StateMessage } from '@stdg/backend-api';
import type { DeadlineRetry, FailedTimeouts, InFlightMarker, LastTimeout } from '../src/timeout-schedule';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';

const TABLE = addressOf(0x7a);
const TABLE_RAW = TABLE.toRawString();
const ALICE = addressOf(0xa1);
const BOB = addressOf(0xb0);
const MAINTAINER = maintainerWalletOf(env.MAINTAINER_SECRET_KEY).wallet.address.toRawString();
const READ_INTERVAL_MS = 2_000;
const SEARCH_INTERVAL_MS = 3_000;
const DEFAULT_ALARM_MARGIN_MS = 1_500;
const EXPIRY_MS = 60_000;
// The re-check time is 7 s after the expiry time, 3 s before the console shows R3.
const SEARCH_GRACE_MS = 7_000;
const LATE_TRACE_MS = 5_000;
const FAILED_EXIT_CODE = 1100;
const DEADLINE_MS = FAKE_START_MS + 60_000;
const DEADLINE_ALARM_MS = DEADLINE_MS + DEFAULT_ALARM_MARGIN_MS;
const EXPIRES_MS = DEADLINE_ALARM_MS + EXPIRY_MS;
const RECHECK_MS = EXPIRES_MS + SEARCH_GRACE_MS;
const NEXT_DEADLINE_MS = DEADLINE_MS + 600_000;
const SEARCH_PATH = '/api/v3/traces';
const BLOCK_TIME_PATH = '/api/v3/masterchainInfo';
const SEQNO_PATH = '/api/v3/walletInformation';
const SEND_PATH = '/api/v3/message';
const TRANSACTIONS_PATH = '/api/v3/transactions';
const CONFIG_PATH = '/api/v2/getConfigParam';

// `exports` gives a typed namespace of the own Durable Object class. `env.TABLES` has no class type.
const tableStub = () => exports.TableObject.getByName(TABLE_RAW);
const stubs = () => [tableStub()];

const alarmOf = (): Promise<number | null> => runInDurableObject(tableStub(), (_, state) => state.storage.getAlarm());

const markerOf = (): Promise<InFlightMarker | undefined> =>
  runInDurableObject(tableStub(), (_, state) => state.storage.get<InFlightMarker>('marker'));

const lastTimeoutOf = (): Promise<LastTimeout | undefined> =>
  runInDurableObject(tableStub(), (_, state) => state.storage.get<LastTimeout>('lastTimeout'));

const retryOf = (): Promise<DeadlineRetry | undefined> =>
  runInDurableObject(tableStub(), (_, state) => state.storage.get<DeadlineRetry>('retry'));

const failedOf = (): Promise<FailedTimeouts | undefined> =>
  runInDurableObject(tableStub(), (_, state) => state.storage.get<FailedTimeouts>('failed'));

const turnState = (roundId: bigint, deadlineMs: number): FakeTableState => ({
  seats: [
    { seatKey: 1, player: ALICE, timeoutCount: 0 },
    { seatKey: 2, player: BOB, timeoutCount: 0 }
  ],
  balances: [],
  pot: 0n,
  roundId,
  turn: { player: ALICE, gate1: 4, gate2: 9, deadlineS: deadlineMs / 1000 }
});

const upkeepEvent = (roundId: bigint, deadlineMs: number): Cell =>
  UpkeepState.toCell(UpkeepState.create({ roundId, playerOnTurn: BOB, turnDeadline: BigInt(deadlineMs / 1000) }));

const countOf = (fake: FakeTonApi, path: string): number => fake.requests.filter((request) => request.path === path).length;

describe('Timeout scheduling', () => {
  let fake: FakeTonApi;
  let lastLt: bigint;

  const takeLt = (): bigint => {
    lastLt += 1n;

    return lastLt;
  };

  // Adds a table transaction for a Timeout of the maintainer that fails with an exit code or starts a
  // new round. `traceOf` is the hash of the external message of the maintainer wallet.
  const addTableTimeout = (
    roundId: bigint,
    outcome: { readonly exitCode: number } | { readonly nextRound: bigint },
    traceOf?: string
  ): void => {
    const lt = takeLt();
    fake.transactions.push({
      account: TABLE_RAW,
      hash: `table-${lt}`,
      lt,
      nowMs: 0,
      inMessageHash: `timeout-${lt}`,
      traceOf,
      inMessage: { source: MAINTAINER, body: Timeout.toCell(Timeout.create({ roundId })).toBoc().toString('base64') },
      ...('exitCode' in outcome
        ? { exitCode: outcome.exitCode }
        : { events: [upkeepEvent(outcome.nextRound, NEXT_DEADLINE_MS).toBoc().toString('base64')] })
    });
  };

  // The fake chain applies the sent Timeout of position `index`: a wallet transaction for its message
  // hash and the next seqno. With an outcome, also the table transaction in the trace of the message.
  const applyTimeout = (index: number, outcome?: { readonly exitCode: number } | { readonly nextRound: bigint }): void => {
    const boc = fake.sentBocs.at(index);
    if (boc === undefined) {
      throw new Error(`No sent Timeout at position ${index}`);
    }

    const { seqno, roundId } = sentMessageOf(boc);
    fake.seqnos.set(MAINTAINER, seqno + 1);
    fake.transactions.push({ account: MAINTAINER, hash: `wallet-${index}`, lt: takeLt(), nowMs: 0, inMessageHash: `fake-hash-${index + 1}` });
    if (outcome !== undefined) {
      addTableTimeout(roundId, outcome, `fake-hash-${index + 1}`);
    }
  };

  // Sends three Timeouts and lets each one fail with the exit code 1100.
  const failThreeTimeouts = async (): Promise<void> => {
    await fireDeadline();
    for (const index of [0, 1, 2]) {
      applyTimeout(index, { exitCode: FAILED_EXIT_CODE });
      await advanceBy(SEARCH_INTERVAL_MS, stubs());
    }
  };

  // Wakes the table object for its first read. The read finds the turn deadline of round 3.
  const start = (): Promise<void> => tableStub().wake(null);

  // Lets the deadline alarm fire with the block time at the turn deadline, so the table object sends a Timeout.
  const fireDeadline = async (): Promise<void> => {
    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo(DEADLINE_ALARM_MS, stubs());
  };

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    lastLt = 10n;
    fake.blockTimeMs = FAKE_START_MS;
    fake.seqnos.set(MAINTAINER, 0);
    setTableGetters(fake, TABLE_RAW, turnState(3n, DEADLINE_MS));
    addTableTransaction(fake, TABLE_RAW, lastLt);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#1 the alarm fires with the fake block time before the turn deadline, and the table object sends no Timeout and sets the alarm again', async () => {
    await start();
    fake.blockTimeMs = DEADLINE_MS - 5_000;

    expect(await advanceTo(DEADLINE_ALARM_MS, stubs())).toBe(1);
    expect(fake.sentBocs).toEqual([]);

    const again = (await alarmOf()) ?? 0;

    expect(again).toBeGreaterThan(DEADLINE_ALARM_MS);

    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo(again, stubs());

    expect(sentMessages(fake)).toEqual([expect.objectContaining({ to: TABLE_RAW, roundId: 3n, seqno: 0 })]);
  });

  test('architecture#2 a table with no browser reads fee prices 60 s old or older before its Timeout, so the Timeout value comes from the new prices', async () => {
    await start();
    const oldValue = minTon('Timeout', fake.feePrices);
    fake.feePrices = { ...fake.feePrices, gas: { ...fake.feePrices.gas, gasPrice: fake.feePrices.gas.gasPrice * 2n } };
    await fireDeadline();

    expect(minTon('Timeout', fake.feePrices)).not.toBe(oldValue);
    expect(sentMessages(fake)).toEqual([expect.objectContaining({ value: minTon('Timeout', fake.feePrices) })]);
  });

  test('architecture#2 a table with no browser and fee prices younger than 60 s sends its Timeout with no fee price read', async () => {
    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo(DEADLINE_ALARM_MS - 30_000, stubs());
    await start();
    const configReads = countOf(fake, CONFIG_PATH);
    await advanceTo(DEADLINE_ALARM_MS, stubs());

    expect(sentMessages(fake)).toHaveLength(1);
    expect(countOf(fake, CONFIG_PATH)).toBe(configReads);
  });

  test('architecture#1 a table object clock 30 s ahead of the fake block time sends no Timeout before the block time reaches the deadline', async () => {
    const clockLeadMs = 30_000;
    await start();
    const steps: { readonly blockTime: number; readonly sends: number }[] = [];
    for (let runs = 0; runs < 5 && fake.sentBocs.length === 0; runs += 1) {
      const alarm = (await alarmOf()) ?? 0;
      fake.blockTimeMs = alarm - clockLeadMs;
      await advanceTo(alarm, stubs());
      steps.push({ blockTime: fake.blockTimeMs, sends: fake.sentBocs.length });
    }

    expect(steps.filter(({ blockTime }) => blockTime < DEADLINE_MS).map(({ sends }) => sends)).toEqual([0]);
    expect(steps.at(-1)).toEqual({ blockTime: expect.any(Number), sends: 1 });
    expect((steps.at(-1)?.blockTime ?? 0) >= DEADLINE_MS).toBe(true);
  });

  test('architecture#2 a dropped Timeout gets a search every 3 s and no second Timeout until the re-check time, then a new Timeout with a new expiry time', async () => {
    await start();
    await fireDeadline();
    const searchesPerStep: number[] = [];
    for (let at = DEADLINE_ALARM_MS + SEARCH_INTERVAL_MS; at < RECHECK_MS; at += SEARCH_INTERVAL_MS) {
      const before = countOf(fake, SEARCH_PATH);
      await advanceTo(at, stubs());
      searchesPerStep.push(countOf(fake, SEARCH_PATH) - before);
    }

    expect(searchesPerStep).toEqual(Array.from({ length: 22 }, () => 1));
    expect(fake.sentBocs).toHaveLength(1);

    await advanceTo(RECHECK_MS, stubs());

    expect(sentMessages(fake).map(({ seqno, validUntil, roundId }) => ({ seqno, validUntil, roundId }))).toEqual([
      { seqno: 0, validUntil: Math.floor(EXPIRES_MS / 1000), roundId: 3n },
      { seqno: 0, validUntil: Math.floor((RECHECK_MS + EXPIRY_MS) / 1000), roundId: 3n }
    ]);
    expect(await markerOf()).toMatchObject({ hash: 'fake-hash-2', roundId: 3n, seqno: 0, sentAt: RECHECK_MS, recheckAt: RECHECK_MS + EXPIRY_MS + SEARCH_GRACE_MS });
  });

  test('architecture#2 the re-check time of a Timeout is 67 s after the signing, with one last lookup at that time', async () => {
    await start();
    await fireDeadline();
    const marker = await markerOf();
    await advanceTo(RECHECK_MS - 1, stubs());
    const before = { searches: countOf(fake, SEARCH_PATH), sends: fake.sentBocs.length };
    await advanceTo(RECHECK_MS, stubs());
    const paths = fake.requests.map(({ path }) => path);

    expect(marker).toMatchObject({ sentAt: DEADLINE_ALARM_MS, recheckAt: DEADLINE_ALARM_MS + EXPIRY_MS + SEARCH_GRACE_MS });
    expect(before.sends).toBe(1);
    expect(countOf(fake, SEARCH_PATH)).toBe(before.searches + 1);
    // The last lookup comes before the second Timeout.
    expect(paths.lastIndexOf(SEARCH_PATH)).toBeLessThan(paths.lastIndexOf(SEND_PATH));
    expect(fake.sentBocs).toHaveLength(2);
  });

  test('architecture#2 a Timeout applied 1 s before its expiry time whose trace shows 5 s after the expiry time becomes confirmed, and no second Timeout follows', async () => {
    await start();
    await fireDeadline();
    await advanceTo(EXPIRES_MS - 1_000, stubs());
    // The wallet transaction and the seqno advance, with no trace in the indexer yet.
    fake.seqnos.set(MAINTAINER, 1);
    await advanceTo(EXPIRES_MS + LATE_TRACE_MS, stubs());
    applyTimeout(0, { nextRound: 4n });
    await advanceTo(RECHECK_MS, stubs());

    expect(await lastTimeoutOf()).toMatchObject({ state: 'confirmed' });
    expect(await markerOf()).toBeUndefined();
    expect(fake.sentBocs).toHaveLength(1);
  });

  test('architecture#2 a Timeout that advances the seqno with no round change removes the marker and runs the scheduling again with no second Timeout from the marker', async () => {
    await start();
    await fireDeadline();
    // The Timeout reached the chain, but the search finds no transaction for its hash.
    fake.seqnos.set(MAINTAINER, 1);
    await advanceTo(RECHECK_MS - 1, stubs());
    const from = fake.requests.length;
    const release = fake.holdNextRequest(SEND_PATH);
    const recheck = advanceTo(RECHECK_MS, stubs());
    await until(() => fake.requests.slice(from).some(({ path }) => path === SEND_PATH));
    const atNextSend = { marker: await markerOf(), lastTimeout: await lastTimeoutOf() };
    release();
    await recheck;
    const paths = fake.requests.slice(from).map(({ path }) => path);
    const recheckSeqnoRead = paths.indexOf(SEQNO_PATH);
    const send = paths.indexOf(SEND_PATH);

    // The scheduling reads the block time again between the re-check and the next send. A send from
    // the marker comes directly after the re-check.
    expect(recheckSeqnoRead).toBeGreaterThanOrEqual(0);
    expect(paths.slice(recheckSeqnoRead, send)).toContain(BLOCK_TIME_PATH);
    expect(sentMessages(fake).map(({ seqno }) => seqno)).toEqual([0, 1]);
    expect(atNextSend).toEqual({ marker: undefined, lastTimeout: { roundId: 3n, sentAt: DEADLINE_ALARM_MS, state: 'sent' } });
  });

  test('architecture#2 a seqno advance keeps the last Timeout sent, and the successful table transaction in the trace makes it confirmed', async () => {
    await start();
    await fireDeadline();
    // The wallet transaction and the seqno advance, with no table transaction in the trace yet.
    applyTimeout(0);
    await advanceBy(SEARCH_INTERVAL_MS, stubs());
    const afterSeqno = await lastTimeoutOf();
    addTableTimeout(3n, { nextRound: 4n }, 'fake-hash-1');
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(afterSeqno).toMatchObject({ state: 'sent' });
    expect(await lastTimeoutOf()).toMatchObject({ state: 'confirmed' });
  });

  test('architecture#2 a failed table transaction in the trace of a Timeout removes the marker and keeps the last Timeout sent', async () => {
    await start();
    // The third failed Timeout stops the Timeouts of the round, so no next Timeout replaces the last one.
    await failThreeTimeouts();

    expect(await markerOf()).toBeUndefined();
    expect(await lastTimeoutOf()).toMatchObject({ state: 'sent' });
  });

  test('architecture#2 a round change before the re-check time removes the marker and sends no Timeout', async () => {
    await start();
    await fireDeadline();
    // The player acts first: the round changes, and the Timeout is lost.
    addTableTransaction(fake, TABLE_RAW, takeLt(), [upkeepEvent(4n, NEXT_DEADLINE_MS)]);
    await advanceTo(RECHECK_MS, stubs());

    expect(await markerOf()).toBeUndefined();
    expect(fake.sentBocs).toHaveLength(1);
    expect(await alarmOf()).toBe(NEXT_DEADLINE_MS + DEFAULT_ALARM_MARGIN_MS);
  });

  test('architecture#2 three failed Timeouts with exit code 1100 stop the Timeouts of that round id and show Timeout failing with 1100, and a new round id sends a Timeout again', async () => {
    await start();
    await failThreeTimeouts();

    expect(sentMessages(fake).map(({ roundId }) => roundId)).toEqual([3n, 3n, 3n]);
    expect(await advanceBy(10 * SEARCH_INTERVAL_MS, stubs())).toBe(0);
    expect(fake.sentBocs).toHaveLength(3);

    const socket = await openTableSocket(TABLE);
    await socket.next();
    const stopped = (await socket.next()) as StateMessage;

    expect(stopped.maintainer.timeoutFailing).toEqual({ exitCode: FAILED_EXIT_CODE });

    addTableTransaction(fake, TABLE_RAW, takeLt(), [upkeepEvent(4n, NEXT_DEADLINE_MS)]);
    await advanceBy(READ_INTERVAL_MS, stubs());
    const nextRound = (await socket.next()) as StateMessage;

    expect(nextRound.maintainer.timeoutFailing).toBeNull();

    fake.blockTimeMs = NEXT_DEADLINE_MS;
    await advanceTo(NEXT_DEADLINE_MS + DEFAULT_ALARM_MARGIN_MS, stubs());

    expect(sentMessages(fake).map(({ roundId }) => roundId)).toEqual([3n, 3n, 3n, 4n]);
  });

  test('architecture#2 a Timeout whose wallet transaction the indexer shows one search before its table transaction keeps its marker until the table transaction is in the trace, then reads the new turn deadline', async () => {
    await start();
    await fireDeadline();
    applyTimeout(0);
    await advanceBy(SEARCH_INTERVAL_MS, stubs());
    const atWalletOnly = { marker: await markerOf(), reads: countOf(fake, TRANSACTIONS_PATH) };
    addTableTimeout(3n, { nextRound: 4n }, 'fake-hash-1');
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(atWalletOnly.marker).toMatchObject({ hash: 'fake-hash-1' });
    expect(countOf(fake, TRANSACTIONS_PATH) - atWalletOnly.reads).toBe(1);
    expect(await markerOf()).toBeUndefined();
    expect(await lastTimeoutOf()).toMatchObject({ state: 'confirmed' });
    expect(await alarmOf()).toBe(NEXT_DEADLINE_MS + DEFAULT_ALARM_MARGIN_MS);
  });

  test('architecture#2 one failed search of the TON HTTP API keeps the in-flight marker and adds no failed Timeout', async () => {
    await start();
    await fireDeadline();
    const marker = await markerOf();
    fake.failNextRequest(SEARCH_PATH);
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(await markerOf()).toMatchObject({ ...marker, searchAt: expect.any(Number) });
    expect(await failedOf()).toMatchObject({ count: 0 });

    applyTimeout(0, { exitCode: FAILED_EXIT_CODE });
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(await failedOf()).toEqual({ roundId: 3n, count: 1, lastExitCode: FAILED_EXIT_CODE });
  });

  test('architecture#3 with no latency sample the alarm time is the turn deadline plus 1.5 s', async () => {
    await start();

    expect(await alarmOf()).toBe(DEADLINE_MS + DEFAULT_ALARM_MARGIN_MS);
  });

  test('architecture#3 the table object keeps one block lag sample each time its alarm fires, and after 20 samples of 2 s the deadline alarm is the turn deadline plus 2.5 s', async () => {
    const blockLagMs = 2_000;
    const socket = await openTableSocket(TABLE);
    for (let runs = 0; runs < 20; runs += 1) {
      const alarm = (await alarmOf()) ?? 0;
      fake.blockTimeMs = alarm - blockLagMs;
      await advanceTo(alarm, stubs());
    }

    const readAlarm = await alarmOf();
    socket.close();
    await until(async () => (await alarmOf()) !== readAlarm);

    expect(await alarmOf()).toBe(DEADLINE_MS + blockLagMs + 500);
  });

  test('architecture#1 a deadline retry is removed when the turn deadline changes', async () => {
    await start();
    fake.blockTimeMs = DEADLINE_MS - 5_000;
    await advanceTo(DEADLINE_ALARM_MS, stubs());

    expect(await retryOf()).toMatchObject({ deadlineMs: DEADLINE_MS });

    addTableTransaction(fake, TABLE_RAW, takeLt(), [upkeepEvent(4n, NEXT_DEADLINE_MS)]);
    await start();

    expect(await retryOf()).toBeUndefined();
  });

  test('architecture#1 a deadline retry is removed when the Timeout of that deadline is confirmed', async () => {
    await start();
    fake.blockTimeMs = DEADLINE_MS - 5_000;
    await advanceTo(DEADLINE_ALARM_MS, stubs());
    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo((await alarmOf()) ?? 0, stubs());

    expect(await retryOf()).toMatchObject({ deadlineMs: DEADLINE_MS });

    applyTimeout(0, { exitCode: FAILED_EXIT_CODE });
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(await retryOf()).toBeUndefined();
  });

  test('versioning#3 an out-of-date table counts a failed Timeout of the maintainer that lands between its upkeep read and its transaction read', async () => {
    setTableGetters(fake, TABLE_RAW, turnState(3n, DEADLINE_MS), [0, 0, 5]);
    await start();
    addTableTransaction(fake, TABLE_RAW, takeLt());
    const release = fake.holdNextRequest(TRANSACTIONS_PATH);
    const read = start();
    await until(() => countOf(fake, TRANSACTIONS_PATH) > 0);
    addTableTimeout(3n, { exitCode: FAILED_EXIT_CODE });
    release();
    await read;
    await start();

    expect(await failedOf()).toEqual({ roundId: 3n, count: 1, lastExitCode: FAILED_EXIT_CODE });
  });

  test('versioning#3 three failed Timeouts stop the Timeouts of an out-of-date table', async () => {
    setTableGetters(fake, TABLE_RAW, turnState(3n, DEADLINE_MS), [0, 0, 5]);
    await start();
    await failThreeTimeouts();

    expect(sentMessages(fake).map(({ roundId }) => roundId)).toEqual([3n, 3n, 3n]);
    expect(await advanceBy(10 * SEARCH_INTERVAL_MS, stubs())).toBe(0);
    expect(fake.sentBocs).toHaveLength(3);
  });

  test('versioning#3 an out-of-date table gets a Timeout after its turn deadline', async () => {
    setTableGetters(fake, TABLE_RAW, turnState(3n, DEADLINE_MS), [0, 0, 5]);
    await start();
    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo(DEADLINE_ALARM_MS - 1, stubs());

    expect(fake.sentBocs).toEqual([]);

    await advanceTo(DEADLINE_ALARM_MS, stubs());

    expect(sentMessages(fake)).toEqual([expect.objectContaining({ to: TABLE_RAW, roundId: 3n })]);
  });

  test('architecture#4 the state message shows the last Timeout to this table as sent, then confirmed', async () => {
    const socket = await openTableSocket(TABLE);
    await socket.next();
    const first = (await socket.next()) as StateMessage;
    await fireDeadline();
    await socket.next();
    await advanceBy(READ_INTERVAL_MS, stubs());
    const sent = (await socket.next()) as StateMessage;
    applyTimeout(0, { nextRound: 4n });
    await advanceTo(DEADLINE_ALARM_MS + SEARCH_INTERVAL_MS, stubs());
    const confirmed = (await socket.next()) as StateMessage;

    expect([first, sent, confirmed].map(({ maintainer }) => maintainer)).toEqual([
      { lastTimeout: null, timeoutFailing: null },
      { lastTimeout: { roundId: '3', sentAt: DEADLINE_ALARM_MS, state: 'sent' }, timeoutFailing: null },
      { lastTimeout: { roundId: '3', sentAt: DEADLINE_ALARM_MS, state: 'confirmed' }, timeoutFailing: null }
    ]);
  });
});

describe('maintainerTimeoutOf', () => {
  const maintainer = maintainerWalletOf(env.MAINTAINER_SECRET_KEY).wallet.address;
  const transactionOf = (source: string | null, body: Cell | null): TonTransaction => ({
    hash: 'h',
    lt: 1n,
    nowMs: 0,
    inMessageHash: null,
    inMessageSource: source,
    inMessageBody: body === null ? null : body.toBoc().toString('base64'),
    exitCode: null,
    events: [],
    outMessages: []
  });
  const timeoutBody = Timeout.toCell(Timeout.create({ roundId: 9n }));

  test('architecture#11 a Timeout body from the maintainer gives its round id', () => {
    expect(maintainerTimeoutOf(transactionOf(maintainer.toRawString(), timeoutBody), maintainer)).toBe(9n);
  });

  test('architecture#11 a Timeout body from a different sender gives null', () => {
    expect(maintainerTimeoutOf(transactionOf(ALICE.toRawString(), timeoutBody), maintainer)).toBeNull();
  });

  test('architecture#11 a body that is no Timeout, an external message and a missing body give null', () => {
    const pass = Pass.toCell(Pass.create());

    expect(maintainerTimeoutOf(transactionOf(maintainer.toRawString(), pass), maintainer)).toBeNull();
    expect(maintainerTimeoutOf(transactionOf(null, timeoutBody), maintainer)).toBeNull();
    expect(maintainerTimeoutOf(transactionOf(maintainer.toRawString(), null), maintainer)).toBeNull();
  });
});
