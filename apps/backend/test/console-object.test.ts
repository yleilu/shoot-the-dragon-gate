// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Address, beginCell } from '@ton/core';
import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { maintainerState } from '../src/maintainer-state';
import { BACKEND_VERSION } from '../src/version';
import {
  connectConsole,
  consoleStub,
  countOf,
  JETTON_MASTER,
  LOBBY_PATH,
  LOBBY_RAW,
  MAINTAINER,
  MAINTAINER_TON,
  nextRead,
  READ_INTERVAL_MS,
  setConsoleChain,
  tableAt,
  walletMessageOf,
  WALLETS
} from './console-fixtures';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock, useInstantWaits } from './fake-clock';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf, closeSockets, openSocket, openTableSocket } from './sockets';
import { until } from './until';
import type { ConsoleMessage, StateMessage } from '@stdg/backend-api';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';

// The console channel of the console object (architecture.md, *Console object*): its reads, its
// messages and the maintainer status.

const FEE_PRICES = {
  gas: { flatGasLimit: '100', flatGasPrice: '6667', gasPrice: '4369067' },
  forward: { lumpPrice: '66667', bitPrice: '4369067', cellPrice: '436906667' }
};
const BLOCK_TIME_PATH = '/api/v3/masterchainInfo';
const TABLE_READ_INTERVAL_MS = 2_000;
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
    vi.restoreAllMocks();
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
      lobby: LOBBY_RAW,
      jettonMaster: JETTON_MASTER.toRawString(),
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

  test('architecture#4 each console message holds the lobby address and the jetton master address of the environment', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket, first } = await connectConsole();
    const second = await nextRead(socket);

    [first, second].forEach((message) => {
      expect(message.lobby).toBe(Address.parse(env.LOBBY_ADDRESS).toRawString());
      expect(message.jettonMaster).toBe(Address.parse(env.JETTON_MASTER_ADDRESS).toRawString());
    });
  });

  test('architecture#4 each address of a state message and a console message has the raw form', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const table = tableAt(0);
    const [alice, bob] = WALLETS;
    if (alice === undefined || bob === undefined) {
      throw new Error('The test needs two wallets');
    }
    setTableGetters(fake, table.toRawString(), {
      seats: [
        { seatKey: 1, player: alice, timeoutCount: 0 },
        { seatKey: 2, player: bob, timeoutCount: 0 }
      ],
      balances: [[alice, 5n]],
      pot: 1n,
      roundId: 1n,
      turn: { player: alice, gate1: 2, gate2: 9, deadlineS: FAKE_START_MS / 1000 + 60 }
    });
    const { first: consoleMessage } = await connectConsole();
    const tableSocket = await openTableSocket(table);
    await tableSocket.next();
    await tableSocket.next();
    // A refused transaction from a player, with the sender in the user-friendly form as a toncenter answer can give it.
    fake.transactions.push({
      account: table.toRawString(),
      hash: 'refused',
      lt: 20n,
      nowMs: 0,
      inMessageHash: 'refused-message',
      inMessage: { source: bob.toString(), body: beginCell().storeUint(0, 32).endCell().toBoc().toString('base64') },
      exitCode: 1203
    });
    await advanceBy(TABLE_READ_INTERVAL_MS, [exports.TableObject.getByName(table.toRawString())]);
    const state = (await tableSocket.next()) as StateMessage;
    const { table: copy } = state;
    if (copy === null || copy.turn === null) {
      throw new Error('The state message has no table state');
    }
    const addresses = [
      consoleMessage.lobby,
      consoleMessage.jettonMaster,
      consoleMessage.maintainer.address,
      ...consoleMessage.tables,
      ...consoleMessage.wallets.map(({ address }) => address),
      ...copy.seats.map(({ player }) => player),
      ...copy.balances.map(({ player }) => player),
      copy.turn.player,
      ...state.refused.map(({ sender }) => sender)
    ];

    expect(state.refused).toHaveLength(1);
    expect(addresses.length).toBeGreaterThan(10);
    addresses.forEach((address) => expect(address).toMatch(/^0:[0-9a-f]{64}$/));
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

  test('architecture#4 a failed first read closes the console channel, and a failed later read keeps it open', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    fake.failingPaths.add(BLOCK_TIME_PATH);
    const refused = await openSocket('/console');
    await refused.next();
    refused.send({ kind: 'wallets', addresses: [] });

    expect(await refused.closed).toEqual({ code: 4001, reason: 'readFailed' });

    fake.failingPaths.delete(BLOCK_TIME_PATH);
    await advanceBy(READ_INTERVAL_MS, [consoleStub()]);
    const { socket } = await connectConsole();
    fake.failingPaths.add(BLOCK_TIME_PATH);
    await advanceBy(READ_INTERVAL_MS, [consoleStub()]);
    fake.failingPaths.delete(BLOCK_TIME_PATH);
    const later = await nextRead(socket);

    expect(later.kind).toBe('console');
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

  test('architecture#4 four 429 answers to the read of the maintainer wallet give no lost contact, and five 429 answers give lost contact', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket } = await connectConsole();
    useInstantWaits();
    fake.rateLimitNext(LOBBY_PATH, 4);
    const fourTimes = await nextRead(socket);
    fake.rateLimitNext(LOBBY_PATH, 5);
    const fiveTimes = await nextRead(socket);

    expect(fourTimes.maintainer.state).toBe('ok');
    expect(fiveTimes.maintainer.state).toBe('lost contact');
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
