// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { reset, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { relayBoc } from '../src/relay';
import {
  connectConsole,
  consoleStub,
  countOf,
  READ_INTERVAL_MS as CONSOLE_READ_INTERVAL_MS,
  reportConsoleActivity,
  setConsoleChain,
  WALLETS
} from './console-fixtures';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock } from './fake-clock';
import { addTableTransaction, EMPTY_TABLE, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { signedBocOf } from './player-wallet';
import { depsOf, join, PLAYER, SEARCH_PATH, setRelayChain, traceOfRelayed } from './relay-fixtures';
import { closeSockets, openTableSocket, reportTableActivity } from './sockets';
import {
  ALICE,
  BOB,
  DEADLINE_ALARM_MS,
  DEADLINE_MS,
  MAINTAINER,
  SEARCH_INTERVAL_MS,
  stubs,
  TABLE,
  TABLE_RAW,
  tableStub,
  timeoutFixtures
} from './timeout-fixtures';
import { until } from './until';
import type { ConsoleMessage } from '@stdg/backend-api';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';
import type { ActivityOption, ClientSocket } from './sockets';

// The reads of a table object and of the console object with idle connections (architecture.md, *Idle connections* and *Chain
// reads*). Each test opens its WebSockets with an explicit activity.

const READ_INTERVAL_MS = 2_000;
const ACTIVITY_GRACE_MS = 30_000;
const EXPIRY_MS = 60_000;
const SEARCH_GRACE_MS = 7_000;
const RECHECK_MS = DEADLINE_ALARM_MS + EXPIRY_MS + SEARCH_GRACE_MS;
const IDLE_CHECK_MS = 600_000;
const IDLE_STEP_MS = 10_000;

const alarmOf = (): Promise<number | null> => runInDurableObject(tableStub(), (_, state) => state.storage.getAlarm());

// Each read of the chain reads the account of the table one time.
const readsOf = (fake: FakeTonApi): number =>
  fake.requests.filter(({ path, address }) => path === '/api/v3/accountStates' && address?.toLowerCase() === TABLE_RAW.toLowerCase()).length;

const searchesOf = (fake: FakeTonApi): number => fake.requests.filter(({ path }) => path === SEARCH_PATH).length;

const turnState = (deadlineMs: number): FakeTableState => ({
  seats: [
    { seatKey: 1, player: ALICE, timeoutCount: 0 },
    { seatKey: 2, player: BOB, timeoutCount: 0 }
  ],
  balances: [],
  pot: 0n,
  roundId: 3n,
  turn: { player: ALICE, gate1: 4, gate2: 9, deadlineS: deadlineMs / 1000 }
});

// Opens a table WebSocket and takes the hello and the first state message.
const connect = async (activity: ActivityOption['activity']): Promise<ClientSocket> => {
  const socket = await openTableSocket(TABLE, { activity });
  await socket.next();
  await socket.next();

  return socket;
};

// The reads in each step of `stepMs`, for `steps` steps.
const readsPerStep = async (fake: FakeTonApi, stepMs: number, steps: number): Promise<number[]> => {
  const reads: number[] = [];
  for (let step = 0; step < steps; step += 1) {
    const before = readsOf(fake);
    await advanceBy(stepMs, stubs());
    reads.push(readsOf(fake) - before);
  }

  return reads;
};

describe('idle table connections', () => {
  let fake: FakeTonApi;
  let lastLt: bigint;

  const takeLt = (): bigint => {
    lastLt += 1n;

    return lastLt;
  };

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    lastLt = 10n;
    fake.blockTimeMs = FAKE_START_MS;
    fake.seqnos.set(MAINTAINER, 0);
    setTableGetters(fake, TABLE_RAW, EMPTY_TABLE);
    addTableTransaction(fake, TABLE_RAW, lastLt);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#13 an idle table socket with no turn deadline makes no read for 10 minutes and sets no alarm, and an active report reads at once', async () => {
    const socket = await connect('idle');
    const reads = await readsPerStep(fake, IDLE_STEP_MS, IDLE_CHECK_MS / IDLE_STEP_MS);

    expect(reads.reduce((sum, count) => sum + count, 0)).toBe(0);
    expect(await alarmOf()).toBeNull();

    const before = readsOf(fake);
    await reportTableActivity(TABLE, socket, 'active');

    expect(await socket.next()).toMatchObject({ kind: 'state' });
    expect(readsOf(fake) - before).toBe(1);

    // The periodic reads continue.
    await advanceBy(READ_INTERVAL_MS, stubs());

    expect(readsOf(fake) - before).toBe(2);
  });

  test('architecture#13 an idle socket with a pending turn deadline gets the alarm at the deadline plus the margin and the Timeout', async () => {
    setTableGetters(fake, TABLE_RAW, turnState(DEADLINE_MS));
    await connect('idle');
    const before = readsOf(fake);

    expect(await alarmOf()).toBe(DEADLINE_MS + 1_500);
    expect(await advanceTo(DEADLINE_ALARM_MS - 1, stubs())).toBe(0);
    expect(readsOf(fake)).toBe(before);

    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo(DEADLINE_ALARM_MS, stubs());

    expect(fake.sentBocs).toHaveLength(1);
  });

  test('architecture#13 an idle socket with an in-flight marker searches every 3 s until the marker ends', async () => {
    setTableGetters(fake, TABLE_RAW, turnState(DEADLINE_MS));
    await connect('idle');
    await timeoutFixtures(fake, takeLt).fireDeadline();
    const readsAfterTimeout = readsOf(fake);
    const searches: number[] = [];
    for (let at = DEADLINE_ALARM_MS + SEARCH_INTERVAL_MS; at < RECHECK_MS; at += SEARCH_INTERVAL_MS) {
      const before = searchesOf(fake);
      await advanceTo(at, stubs());
      searches.push(searchesOf(fake) - before);
    }

    expect(searches).toEqual(Array.from({ length: 22 }, () => 1));
    expect(readsOf(fake)).toBe(readsAfterTimeout);
  });

  test('architecture#13 an idle socket with a relayed message searches every 3 s until the search ends', async () => {
    setRelayChain(fake);
    await connect('idle');
    const readsAtConnect = readsOf(fake);
    const nextInTrace = traceOfRelayed(fake, [TABLE]);
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    nextInTrace();
    const searches: number[] = [];
    for (let at = SEARCH_INTERVAL_MS; at < EXPIRY_MS + SEARCH_GRACE_MS; at += SEARCH_INTERVAL_MS) {
      const before = searchesOf(fake);
      await advanceTo(FAKE_START_MS + at, stubs());
      searches.push(searchesOf(fake) - before);
    }
    const readsBeforeEnd = readsOf(fake) - readsAtConnect;
    await advanceTo(FAKE_START_MS + EXPIRY_MS + SEARCH_GRACE_MS, stubs());

    // Searches at 3, 6, … 66 s with no read, then the last search at 67 s and one read.
    expect(searches).toEqual(Array.from({ length: 22 }, () => 1));
    expect(readsBeforeEnd).toBe(0);
    expect(searchesOf(fake)).toBe(23);
    expect(readsOf(fake) - readsAtConnect).toBe(1);
    expect(await alarmOf()).toBeNull();
  });

  test('architecture#13 one active and one idle socket read about every 2 s, and the reads stop when the active one closes', async () => {
    const active = await connect('active');
    const idle = await connect('idle');
    const reads = await readsPerStep(fake, READ_INTERVAL_MS, 5);

    expect(reads).toEqual([1, 1, 1, 1, 1]);
    // The idle socket stays open and gets each state message.
    expect(idle.drain()).toHaveLength(5);

    active.close();
    await until(async () => (await alarmOf()) === null);
    const afterClose = readsOf(fake);
    await readsPerStep(fake, READ_INTERVAL_MS, 10);

    expect(readsOf(fake)).toBe(afterClose);
  });

  test('architecture#13 a socket with no report reads for 30 s after the open, then stops', async () => {
    await connect('none');
    const inGrace = await readsPerStep(fake, READ_INTERVAL_MS, ACTIVITY_GRACE_MS / READ_INTERVAL_MS);
    const afterGrace = await readsPerStep(fake, READ_INTERVAL_MS, 30);

    // Reads at 2, 4, … 28 s. At 30 s the grace ended.
    expect(inGrace).toEqual([...Array.from({ length: 14 }, () => 1), 0]);
    expect(afterGrace.reduce((sum, count) => sum + count, 0)).toBe(0);
    expect(await alarmOf()).toBeNull();
  });

  test('architecture#13 a second active report within 2 s of the last read makes no extra read', async () => {
    const socket = await connect('idle');
    await advanceBy(IDLE_STEP_MS, stubs());
    await reportTableActivity(TABLE, socket, 'active');
    await socket.next();
    const readAt = Date.now();
    const afterFirst = readsOf(fake);
    await advanceBy(READ_INTERVAL_MS / 2, stubs());
    await reportTableActivity(TABLE, socket, 'idle');
    await reportTableActivity(TABLE, socket, 'active');

    expect(readsOf(fake)).toBe(afterFirst);
    expect(await alarmOf()).toBe(readAt + READ_INTERVAL_MS);

    await advanceTo(readAt + READ_INTERVAL_MS, stubs());

    expect(readsOf(fake)).toBe(afterFirst + 1);
  });

  test('architecture#13 an unknown message keeps the socket open and its state idle', async () => {
    const socket = await connect('idle');
    const before = readsOf(fake);
    socket.send({ kind: 'activity', state: 'away' });
    socket.send('x');
    await advanceBy(IDLE_STEP_MS, stubs());

    expect(readsOf(fake)).toBe(before);
    expect(await alarmOf()).toBeNull();

    // The table object handles the messages of one socket in order. So the read after this report
    // shows that it handled the two messages before it, and that the socket still has its activity.
    await reportTableActivity(TABLE, socket, 'active');

    expect(await socket.next()).toMatchObject({ kind: 'state' });
    expect(readsOf(fake)).toBe(before + 1);
    expect(await Promise.race([socket.closed, Promise.resolve('open')])).toBe('open');
  });

  test('architecture#13 an active report keeps the turn-deadline alarm when it is earlier', async () => {
    // A deadline before the fee prices of the open read get old, so no fee price read comes first.
    const deadlineMs = FAKE_START_MS + 20_000;
    const deadlineAlarmMs = deadlineMs + 1_500;
    setTableGetters(fake, TABLE_RAW, turnState(deadlineMs));
    const socket = await connect('idle');
    await advanceTo(deadlineAlarmMs - READ_INTERVAL_MS / 2, stubs());
    const before = readsOf(fake);
    await reportTableActivity(TABLE, socket, 'active');
    await socket.next();

    // The read at once sets the next read 2 s later, after the deadline alarm.
    expect(readsOf(fake)).toBe(before + 1);
    expect(await alarmOf()).toBe(deadlineAlarmMs);
  });

  test('architecture#13 a repeated active report on an active table socket makes no read and sends no state message', async () => {
    const socket = await connect('active');
    // With no alarm, the read is due 2 s later, so an active report that the table object handles reads at once.
    await runInDurableObject(tableStub(), (_, state) => state.storage.deleteAlarm());
    await advanceBy(READ_INTERVAL_MS, stubs());
    const before = readsOf(fake);
    socket.send({ kind: 'activity', state: 'active' });
    // The table object handles the messages of one socket in order. So the idle report shows that it handled the repeated report.
    await reportTableActivity(TABLE, socket, 'idle');

    expect(readsOf(fake)).toBe(before);
    expect(socket.drain()).toEqual([]);
    expect(await alarmOf()).toBeNull();
  });

  test('architecture#13 the attachment of an idle table socket holds the open time and the state idle', async () => {
    await connect('idle');
    const attachment = await runInDurableObject(tableStub(), (_, state) => state.getWebSockets()[0]?.deserializeAttachment());

    expect(attachment).toEqual({ activity: { openedAt: FAKE_START_MS, state: 'idle' } });
  });
});

// Each read of the console object reads the block time one time.
const consoleReadsOf = (fake: FakeTonApi): number => countOf(fake, '/api/v3/masterchainInfo');

// The attachment of the one console channel.
const channelAttachment = (): Promise<{ readonly wallets: readonly string[] } | undefined> =>
  runInDurableObject(consoleStub(), (_, state) => state.getWebSockets().at(0)?.deserializeAttachment() as { readonly wallets: readonly string[] } | undefined);

const consoleAlarmOf = (): Promise<number | null> => runInDurableObject(consoleStub(), (_, state) => state.storage.getAlarm());

describe('idle console channels', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    setConsoleChain(fake, { nextIndex: 0, open: [] });
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#13 a console channel that reports idle makes no periodic read and sets no alarm, and an active report gives one read and one console message', async () => {
    const { socket } = await connectConsole(WALLETS, { activity: 'idle' });
    const before = consoleReadsOf(fake);

    expect(await consoleAlarmOf()).toBeNull();

    for (let step = 0; step < IDLE_CHECK_MS / IDLE_STEP_MS; step += 1) {
      await advanceBy(IDLE_STEP_MS, [consoleStub()]);
    }

    expect(consoleReadsOf(fake)).toBe(before);
    expect(await consoleAlarmOf()).toBeNull();

    await reportConsoleActivity(socket, 'active');
    const message = (await socket.next()) as ConsoleMessage;

    expect(message.kind).toBe('console');
    expect(consoleReadsOf(fake)).toBe(before + 1);
    expect(socket.drain()).toEqual([]);

    // The periodic reads continue.
    await advanceBy(CONSOLE_READ_INTERVAL_MS, [consoleStub()]);

    expect(consoleReadsOf(fake)).toBe(before + 2);
  });

  test('architecture#13 a repeated active report on an active console channel makes no read and writes no alarm', async () => {
    const { socket } = await connectConsole();
    await runInDurableObject(consoleStub(), (_, state) => state.storage.deleteAlarm());
    const [wallet] = WALLETS;
    socket.send({ kind: 'activity', state: 'active' });
    // The console object handles the messages of one channel in order. A hello inside 5 s after a read
    // makes no read and sets no alarm, so its wallets show that the console object handled the report.
    socket.send({ kind: 'wallets', addresses: [wallet?.toString()] });
    await until(async () => (await channelAttachment())?.wallets.length === 1);

    expect(await consoleAlarmOf()).toBeNull();

    // With no alarm, the read is due 5 s later, so an active report that the console object handles reads at once.
    await runInDurableObject(consoleStub(), (_, state) => state.storage.deleteAlarm());
    await advanceBy(CONSOLE_READ_INTERVAL_MS, [consoleStub()]);
    const before = consoleReadsOf(fake);
    socket.send({ kind: 'activity', state: 'active' });
    // The idle report shows that the console object handled the repeated report.
    await reportConsoleActivity(socket, 'idle');

    expect(consoleReadsOf(fake)).toBe(before);
    expect(socket.drain()).toEqual([]);
  });

  test('architecture#13 the attachment of an idle console channel holds its wallets, the open time and the state idle', async () => {
    await connectConsole(WALLETS, { activity: 'idle' });

    expect(await channelAttachment()).toEqual({
      wallets: WALLETS.map((wallet) => wallet.toRawString()),
      sent: true,
      activity: { openedAt: FAKE_START_MS, state: 'idle' }
    });
  });
});
