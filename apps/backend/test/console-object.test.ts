// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { TableDeployBounced, TableOpenRefused } from '@stdg/contracts-ts/src/gen/GameLobby.gen';
import { beginCell } from '@ton/core';
import { reset, runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { maintainerState } from '../src/maintainer-state';
import { BACKEND_VERSION } from '../src/version';
import { WALLET_OBJECT_NAME } from '../src/wallet-object';
import {
  addLobbyTransaction,
  connectConsole,
  consoleStub,
  LOBBY_PATH,
  MAINTAINER,
  MAINTAINER_TON,
  openTable,
  READ_INTERVAL_MS,
  setConsoleChain,
  setOpenTable,
  STRANGER,
  tableAt,
  tableOpened,
  walletMessageOf,
  WALLETS
} from './console-fixtures';
import { advanceBy, FAKE_START_MS, useFakeClock } from './fake-clock';
import { useFakeTonApi } from './fake-ton-api';
import { join, PLAYER } from './relay-fixtures';
import { setActiveWallet, signedBocOf } from './player-wallet';
import { closeSockets } from './sockets';
import { until } from './until';
import type { ConsoleMessage } from '@stdg/backend-api';
import type { Address } from '@ton/core';
import type { FakeTonApi } from './fake-ton-api';

const FEE_PRICES = {
  gas: { flatGasLimit: '100', flatGasPrice: '6667', gasPrice: '4369067' },
  forward: { lumpPrice: '66667', bitPrice: '4369067', cellPrice: '436906667' }
};

const consoleAlarm = (): Promise<number | null> => runInDurableObject(consoleStub(), (_, state) => state.storage.getAlarm());

const tableAlarm = (table: Address): Promise<number | null> =>
  runInDurableObject(exports.TableObject.getByName(table.toRawString()), (_, state) => state.storage.getAlarm());

// The requests of the fake TON API that name an address.
const requestsTo = (fake: FakeTonApi, address: string, path?: string): number =>
  fake.requests.filter((request) => request.address === address && (path === undefined || request.path === path)).length;

describe('console object', () => {
  let fake: FakeTonApi;

  // Runs the next read of the console object and gives its console message.
  const nextRead = async (socket: { readonly next: () => Promise<unknown> }): Promise<ConsoleMessage> => {
    await advanceBy(READ_INTERVAL_MS, [consoleStub()]);

    return (await socket.next()) as ConsoleMessage;
  };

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
    // The second read needs no fee prices, no getter and no jetton wallet address: they stay from the first read.
    expect(secondReadPaths.toSorted()).toEqual(
      [
        LOBBY_PATH,
        LOBBY_PATH,
        '/api/v3/masterchainInfo',
        ...WALLETS.map(() => '/api/v3/walletInformation'),
        ...WALLETS.map(() => '/api/v3/jetton/wallets')
      ].toSorted()
    );
  });

  test('architecture#4 a lobby with next index 3 and no table wallet at index 1 lists indexes 0 and 2, then a TableOpened of index 3 adds a third table and its open result', async () => {
    setConsoleChain(fake, { nextIndex: 3, open: [0, 2] });
    setOpenTable(fake, tableAt(3));
    const { socket, first } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(42n, WALLETS[0] ?? STRANGER, 3)] });
    const second = await nextRead(socket);

    expect(first.tables).toEqual([tableAt(0).toRawString(), tableAt(2).toRawString()]);
    expect(second.tables).toEqual([0, 2, 3].map((index) => tableAt(index).toRawString()));
    expect(second.openResults).toEqual([{ kind: 'opened', queryId: '42', table: tableAt(3).toRawString() }]);
  });

  test('architecture#4 a table with a config and no table wallet is not in the list', async () => {
    setConsoleChain(fake, { nextIndex: 2, open: [0] });
    setOpenTable(fake, tableAt(1));
    fake.setGetMethod(tableAt(1).toRawString(), 'get_table_wallet', [{ type: 'null' }]);
    const { first } = await connectConsole();

    expect(first.tables).toEqual([tableAt(0).toRawString()]);
  });

  test('architecture#4 the open results of a channel hold each refusal, each accepted open and each bounced deploy of its wallets, in the order of the lobby transactions', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const [w1, w2, w3] = WALLETS;
    if (w1 === undefined || w2 === undefined || w3 === undefined) {
      throw new Error('The test needs 3 wallets');
    }

    const { socket } = await connectConsole([w1, w2, w3]);
    const bouncedTable = tableAt(4);
    const openedAt = FAKE_START_MS - 3_000;
    addLobbyTransaction(fake, 20n, {
      inMessage: { from: w2, body: openTable(8n) },
      outMessages: [{ to: w2, body: TableOpenRefused.toCell(TableOpenRefused.create({ queryId: 8n, exitCode: 1003n })) }]
    });
    addLobbyTransaction(fake, 21n, { nowMs: openedAt, inMessage: { from: w3, body: openTable(9n) } });
    addLobbyTransaction(fake, 22n, {
      inMessageHash: 'bounce-1',
      // A bounced message: the bounce opcode 0xffffffff, then the start of the deploy body.
      inMessage: { from: bouncedTable, body: beginCell().storeUint(0xffffffff, 32).endCell() },
      outMessages: [{ to: w1, body: TableDeployBounced.toCell(TableDeployBounced.create({ queryId: 10n })) }]
    });
    fake.transactions.push({ account: bouncedTable.toRawString(), hash: 'deploy', lt: 5n, nowMs: 0, inMessageHash: 'deploy-1', traceOf: 'bounce-1', exitCode: 9 });
    addLobbyTransaction(fake, 23n, {
      inMessage: { from: STRANGER, body: openTable(11n) },
      outMessages: [{ to: STRANGER, body: TableOpenRefused.toCell(TableOpenRefused.create({ queryId: 11n, exitCode: 1003n })) }]
    });
    const message = await nextRead(socket);

    expect(message.openResults).toEqual([
      { kind: 'refused', queryId: '8', exitCode: 1003 },
      { kind: 'accepted', queryId: '9', openedAt },
      { kind: 'bounced', queryId: '10', exitCode: 9 }
    ]);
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
    const sentAt = FAKE_START_MS - 1_000;
    const table = tableAt(0);
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    await runInDurableObject(exports.WalletObject.getByName(WALLET_OBJECT_NAME), (_, state) => {
      state.storage.sql.exec(
        'UPDATE wallet_state SET timeout_count = 3, last_table = ?, last_round_id = ?, last_sent_at = ? WHERE id = 1',
        table.toRawString(),
        '7',
        sentAt
      );
    });
    await runInDurableObject(exports.TableObject.getByName(table.toRawString()), (_, state) =>
      state.storage.put('lastTimeout', { roundId: 7n, sentAt, state: 'confirmed' })
    );
    const { first } = await connectConsole();

    expect(first.maintainer).toEqual({
      address: MAINTAINER,
      ton: MAINTAINER_TON.toString(),
      timeoutsSent: 3,
      lastTimeout: { table: table.toRawString(), timeout: { roundId: '7', sentAt, state: 'confirmed' } },
      state: 'ok'
    });
    // The only request about the maintainer wallet is the read of its balance.
    expect(fake.requests.filter(({ address }) => address === MAINTAINER).map(({ path }) => path)).toEqual([LOBBY_PATH]);
  });

  test('architecture#4 a folded TableOpened of a new table wakes its table object one time, and that object reads the chain one time', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    setOpenTable(fake, tableAt(1));
    const { socket } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(1n, WALLETS[0] ?? STRANGER, 1)] });
    await nextRead(socket);
    const afterWake = requestsTo(fake, tableAt(1).toRawString(), '/api/v3/runGetMethod');
    await nextRead(socket);
    await nextRead(socket);

    // One read at the first start: get_version() and the 4 getters of the copy.
    expect(afterWake).toBe(5);
    expect(requestsTo(fake, tableAt(1).toRawString(), '/api/v3/runGetMethod')).toBe(5);
    // A table of the getter list of the first start gets no wake.
    expect(requestsTo(fake, tableAt(0).toRawString(), '/api/v3/runGetMethod')).toBe(1);
  });

  test('architecture#4 isKnownOpenTable is true for a table of the getter list and for a folded TableOpened, and false for a table that waits for its TableReady', async () => {
    setConsoleChain(fake, { nextIndex: 3, open: [0, 2] });
    setOpenTable(fake, tableAt(3));
    fake.setGetMethod(tableAt(1).toRawString(), 'get_table_wallet', [{ type: 'null' }]);
    const { socket } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(0n, null, 3)] });
    await nextRead(socket);
    const before = fake.requests.length;
    const known = await Promise.all([0, 1, 2, 3].map((index) => consoleStub().isKnownOpenTable(tableAt(index).toRawString())));

    expect(known).toEqual([true, false, true, true]);
    expect(fake.requests.length).toBe(before);
  });

  test('architecture#4 a relayed message to a table whose TableOpened the console object folded wakes its table object', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    setOpenTable(fake, tableAt(3));
    setActiveWallet(fake, PLAYER.address, PLAYER.init);
    const { socket } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(3n, PLAYER.address, 3)] });
    await nextRead(socket);
    const alarmBefore = await tableAlarm(tableAt(3));
    const response = await exports.default.fetch('https://backend.test/relay', {
      method: 'POST',
      body: JSON.stringify({ boc: signedBocOf(PLAYER, [join(tableAt(3))]) })
    });

    expect(await response.json()).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(alarmBefore).toBeNull();
    // The table object searches for the relayed message (architecture.md, *Chain reads*, time 2).
    expect(await tableAlarm(tableAt(3))).not.toBeNull();
  });
});
