// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { reset, runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { maintainerState } from '../src/maintainer-state';
import { BACKEND_VERSION } from '../src/version';
import {
  connectConsole,
  consoleStub,
  countOf,
  LOBBY_PATH,
  MAINTAINER,
  MAINTAINER_TON,
  nextRead,
  READ_INTERVAL_MS,
  setConsoleChain,
  tableAt,
  walletMessageOf,
  WALLETS
} from './console-fixtures';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock } from './fake-clock';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf, closeSockets, openSocket } from './sockets';
import { until } from './until';
import type { ConsoleMessage } from '@stdg/backend-api';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';

// The console channel of the console object (architecture.md, *Console object*): its reads, its
// messages and the maintainer status.

const FEE_PRICES = {
  gas: { flatGasLimit: '100', flatGasPrice: '6667', gasPrice: '4369067' },
  forward: { lumpPrice: '66667', bitPrice: '4369067', cellPrice: '436906667' }
};
const BLOCK_TIME_PATH = '/api/v3/masterchainInfo';
// The default alarm margin of a table object before 20 lag samples exist.
const DEFAULT_ALARM_MARGIN_MS = 1_500;
const FEE_PRICE_MAX_AGE_MS = 60_000;
const BUDGET_STEP_MS = 1_000;
const CONSOLE_REQUESTS_PER_STEP = 4;
const CONFIG_PATH = '/api/v2/getConfigParam';

// The wallets that the console object keeps for its one channel.
const channelWallets = (): Promise<unknown[]> =>
  runInDurableObject(consoleStub(), (_, state) => {
    const attachment: unknown = state.getWebSockets().at(0)?.deserializeAttachment();

    return typeof attachment === 'object' && attachment !== null && 'wallets' in attachment && Array.isArray(attachment.wallets)
      ? attachment.wallets
      : [];
  });

const consoleAlarm = (): Promise<number | null> => runInDurableObject(consoleStub(), (_, state) => state.storage.getAlarm());

describe('console object', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('versioning#3 the first message of the console channel holds the backend version', async () => {
    setConsoleChain(fake, { nextIndex: 0, open: [] });
    const { hello } = await connectConsole();

    expect(hello).toEqual({ kind: 'hello', version: BACKEND_VERSION });
  });

  test('architecture#4 one console channel with 5 wallet addresses gets a console message about every 5 s with the block time, the fee prices, the maintainer status, the lobby table list, the open results and the data of each wallet', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket, first } = await connectConsole();
    const firstAlarm = await consoleAlarm();
    const before = fake.requests.length;
    const early = await advanceBy(READ_INTERVAL_MS - 1, [consoleStub()]);
    const due = await advanceBy(1, [consoleStub()]);
    const second = (await socket.next()) as ConsoleMessage;
    const secondReadPaths = fake.requests.slice(before).map(({ path }) => path);

    expect(first).toEqual({
      kind: 'console',
      blockTime: fake.blockTimeMs,
      feePrices: FEE_PRICES,
      maintainer: { address: MAINTAINER, ton: MAINTAINER_TON.toString(), timeoutsSent: 0, lastTimeout: null, state: 'ok' },
      tables: [tableAt(0).toRawString()],
      openResults: [],
      wallets: WALLETS.map((wallet, n) => walletMessageOf(wallet, n + 1))
    });
    expect(firstAlarm).toBe(FAKE_START_MS + READ_INTERVAL_MS);
    expect({ early, due }).toEqual({ early: 0, due: 1 });
    expect(second).toEqual(first);
    // The second read needs no fee prices, no getter and no jetton wallet address: they stay from the
    // first read. One request reads GameLobby and the maintainer wallet, one the 5 wallets and one their jetton wallets.
    expect(secondReadPaths.toSorted()).toEqual([LOBBY_PATH, BLOCK_TIME_PATH, '/api/v3/walletStates', '/api/v3/jetton/wallets'].toSorted());
  });

  test('architecture#4 the console read at the 60 s age of the fee prices reads no fee price, and the next 1 s step reads them with no console read', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket } = await connectConsole();
    for (let at = READ_INTERVAL_MS; at < FEE_PRICE_MAX_AGE_MS; at += READ_INTERVAL_MS) {
      await nextRead(socket);
    }

    const before = fake.requests.length;
    const read = await nextRead(socket);
    const readPaths = fake.requests.slice(before).map(({ path }) => path);
    const afterRead = fake.requests.length;
    await advanceTo(FAKE_START_MS + FEE_PRICE_MAX_AGE_MS + BUDGET_STEP_MS, [consoleStub()]);

    expect(read.feePrices).toEqual(FEE_PRICES);
    expect(readPaths).toHaveLength(CONSOLE_REQUESTS_PER_STEP);
    expect(readPaths).not.toContain(CONFIG_PATH);
    expect(fake.requests.slice(afterRead).map(({ path }) => path)).toEqual([CONFIG_PATH, CONFIG_PATH]);
  });

  test('architecture#4 after a failed fee price read the console object tries again after its next read, not in each 1 s step', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket } = await connectConsole();
    for (let at = READ_INTERVAL_MS; at < FEE_PRICE_MAX_AGE_MS - READ_INTERVAL_MS; at += READ_INTERVAL_MS) {
      await nextRead(socket);
    }

    fake.failingPaths.add(CONFIG_PATH);
    const before = countOf(fake, CONFIG_PATH);
    const reads = 3;
    // 1 s steps through the reads at 60 s, 65 s and 70 s and the step after each of them.
    for (let at = FAKE_START_MS + FEE_PRICE_MAX_AGE_MS - READ_INTERVAL_MS; at < FAKE_START_MS + FEE_PRICE_MAX_AGE_MS + reads * READ_INTERVAL_MS; at += BUDGET_STEP_MS) {
      await advanceTo(at + BUDGET_STEP_MS, [consoleStub()]);
    }

    // One failed try in the step after each read: the first parameter fails, so the second gets no request.
    expect(countOf(fake, CONFIG_PATH) - before).toBe(reads);
  });

  test('architecture#4 a fee price read that succeeds after a failure reads both parameters one time', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    await connectConsole();
    fake.failNextRequest(CONFIG_PATH);
    const before = countOf(fake, CONFIG_PATH);
    for (let at = FAKE_START_MS; at < FAKE_START_MS + FEE_PRICE_MAX_AGE_MS + 3 * READ_INTERVAL_MS; at += BUDGET_STEP_MS) {
      await advanceTo(at + BUDGET_STEP_MS, [consoleStub()]);
    }

    expect(countOf(fake, CONFIG_PATH) - before).toBe(3);
  });

  test('architecture#4 with fresh fee prices the console object sets no alarm for a fee price step', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    await connectConsole();

    expect(await consoleAlarm()).toBe(FAKE_START_MS + READ_INTERVAL_MS);
    expect(await advanceTo(FAKE_START_MS + READ_INTERVAL_MS - 1, [consoleStub()])).toBe(0);
  });

  test('architecture#4 an open console channel with no hello yet gets a console message 5 s after it opened', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const socket = await openSocket('/console');
    await socket.next();
    const alarm = await consoleAlarm();
    const message = await nextRead(socket);

    expect(alarm).toBe(FAKE_START_MS + READ_INTERVAL_MS);
    expect({ tables: message.tables, wallets: message.wallets }).toEqual({ tables: [tableAt(0).toRawString()], wallets: [] });
  });

  test('architecture#4 a second hello inside 5 s after a read changes the wallets of the channel and adds no read', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const [wallet] = WALLETS;
    if (wallet === undefined) {
      throw new Error('The test needs a wallet');
    }

    const { socket } = await connectConsole();
    const reads = countOf(fake, BLOCK_TIME_PATH);
    socket.send({ kind: 'wallets', addresses: [wallet.toString()] });
    // The console object handled the second hello when the channel holds its one wallet.
    await until(async () => (await channelWallets()).length === 1);
    const message = await nextRead(socket);

    expect(message.wallets).toEqual([walletMessageOf(wallet, 1)]);
    expect(countOf(fake, BLOCK_TIME_PATH) - reads).toBe(1);
  });

  test('architecture#4 the console object refuses a hello with more than 5 wallets: it closes the channel and reads nothing', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const socket = await openSocket('/console');
    await socket.next();
    socket.send({ kind: 'wallets', addresses: [...WALLETS, addressOf(0x5e)].map((wallet) => wallet.toString()) });

    expect(await socket.closed).toEqual({ code: 1008, reason: 'expected at most 5 wallets' });
    expect(countOf(fake, '/api/v3/walletInformation')).toBe(0);
  });

  test('architecture#4 after the console channel closes the console object makes no read and sets no alarm', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket } = await connectConsole();
    const openAlarm = await consoleAlarm();
    socket.close();
    await until(async () => (await consoleAlarm()) === null);
    const before = fake.requests.length;
    const alarms = await advanceBy(4 * READ_INTERVAL_MS, [consoleStub()]);

    expect(openAlarm).not.toBeNull();
    expect(alarms).toBe(0);
    expect(fake.requests.length).toBe(before);
  });

  test('architecture#4 each failed read of the maintainer wallet gives the state lost contact', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket, first } = await connectConsole();
    fake.failingAddresses.add(MAINTAINER);
    const failed = await nextRead(socket);
    const failedAgain = await nextRead(socket);
    fake.failingAddresses.delete(MAINTAINER);
    const back = await nextRead(socket);

    expect(first.maintainer.state).toBe('ok');
    expect([failed, failedAgain].map(({ maintainer }) => maintainer.state)).toEqual(['lost contact', 'lost contact']);
    expect(failed.wallets).toEqual(first.wallets);
    expect(back.maintainer.state).toBe('ok');
  });

  test('architecture#4 one 429 answer to the read of the maintainer wallet gives no lost contact, and two 429 answers give lost contact', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket } = await connectConsole();
    fake.rateLimitNext(LOBBY_PATH, 1);
    const once = await nextRead(socket);
    fake.rateLimitNext(LOBBY_PATH, 2);
    const twice = await nextRead(socket);

    expect(once.maintainer.state).toBe('ok');
    expect(twice.maintainer.state).toBe('lost contact');
  });

  test('demo#6 the maintainer state is ok from 10 times the Timeout reserve, low from the reserve, too low below it, and lost contact after a failed read', () => {
    expect([1_000n, 999n, 100n, 99n, null].map((balance) => maintainerState(balance, 100n))).toEqual([
      'ok',
      'low',
      'low',
      'tooLow',
      'lostContact'
    ]);
  });

  test('architecture#2 the Timeout count of the console message comes from the wallet object with no request for it', async () => {
    const [player] = WALLETS;
    if (player === undefined) {
      throw new Error('The test needs a wallet');
    }

    // Two tables whose turns end 10 s apart. Each table object sends one Timeout through the wallet object.
    const deadlines = [FAKE_START_MS + 60_000, FAKE_START_MS + 70_000];
    const tables = [tableAt(0), tableAt(1)];
    const stubs = () => tables.map((table) => exports.TableObject.getByName(table.toRawString()));
    const turnUntil = (deadlineMs: number): FakeTableState => ({
      ...EMPTY_TABLE,
      seats: [{ seatKey: 1, player, timeoutCount: 0 }],
      roundId: 3n,
      turn: { player, gate1: 4, gate2: 9, deadlineS: deadlineMs / 1000 }
    });
    setConsoleChain(fake, { nextIndex: 0, open: [] });
    tables.forEach((table, n) => setTableGetters(fake, table.toRawString(), turnUntil(deadlines[n] ?? 0)));
    fake.seqnos.set(MAINTAINER, 0);
    await Promise.all(stubs().map((stub) => stub.wake(null)));
    fake.blockTimeMs = deadlines[1] ?? 0;
    await advanceTo((deadlines[0] ?? 0) + DEFAULT_ALARM_MARGIN_MS, stubs());
    // The first Timeout reached the chain, so the wallet object can send the next one.
    fake.seqnos.set(MAINTAINER, 1);
    const lastSentAt = (deadlines[1] ?? 0) + DEFAULT_ALARM_MARGIN_MS;
    await advanceTo(lastSentAt, stubs());
    const before = fake.requests.length;
    const { first } = await connectConsole();

    expect(fake.sentBocs).toHaveLength(2);
    expect(first.maintainer).toEqual({
      address: MAINTAINER,
      ton: MAINTAINER_TON.toString(),
      timeoutsSent: 2,
      lastTimeout: { table: tables[1]?.toRawString(), timeout: { roundId: '3', sentAt: lastSentAt, state: 'sent' } },
      state: 'ok'
    });
    // The only request of the console object about the maintainer wallet is the read of its balance.
    expect(fake.requests.slice(before).filter(({ address }) => address === MAINTAINER).map(({ path }) => path)).toEqual([LOBBY_PATH]);
  });
});
