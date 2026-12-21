// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { beginCell } from '@ton/core';
import { TableDeployBounced, TableOpenRefused } from '@stdg/contracts-ts/src/gen/GameLobby.gen';
import { reset, runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  addLobbyTransaction,
  connectConsole,
  LOBBY_RAW,
  consoleStub,
  countOf,
  nextRead,
  openTable,
  setConsoleChain,
  setOpenTable,
  STRANGER,
  tableAt,
  tableOpened,
  WALLETS
} from './console-fixtures';
import { FAKE_START_MS, useFakeClock } from './fake-clock';
import { useFakeTonApi } from './fake-ton-api';
import { join, PLAYER } from './relay-fixtures';
import { setActiveWallet, signedBocOf } from './player-wallet';
import { closeSockets } from './sockets';
import type { Address, Cell } from '@ton/core';
import type { FakeTonApi } from './fake-ton-api';

// The lobby data of the console object (architecture.md, *Console object*, *Player message relay*):
// the lobby table list, the open results and the known open tables.

const GET_METHOD_PATH = '/api/v3/runGetMethod';
// The open bounce window: the console object keeps an open result for 86400 s after its lobby transaction.
const OPEN_WINDOW_MS = 86_400_000;
// The bound of a bounce whose failed table transaction is not indexed: 60 s by the block time, or 12 tries.
const BOUNCE_BOUND_MS = 60_000;
const BOUNCE_TRIES = 12;

const tableAlarm = (table: Address): Promise<number | null> =>
  runInDurableObject(exports.TableObject.getByName(table.toRawString()), (_, state) => state.storage.getAlarm());

// The requests of the fake TON API that name an address.
const requestsTo = (fake: FakeTonApi, address: string, path?: string): number =>
  fake.requests.filter((request) => request.address === address && (path === undefined || request.path === path)).length;

const refusal = (queryId: bigint): Cell => TableOpenRefused.toCell(TableOpenRefused.create({ queryId, exitCode: 1003n }));

// A bounced message: the bounce opcode 0xffffffff, then the start of the deploy body.
const BOUNCED_DEPLOY = beginCell().storeUint(0xffffffff, 32).endCell();

describe('console object lobby', () => {
  let fake: FakeTonApi;

  const firstWallet = (): Address => {
    const [wallet] = WALLETS;
    if (wallet === undefined) {
      throw new Error('The test needs a wallet');
    }

    return wallet;
  };

  // Adds a lobby transaction at an lt: a bounced deploy of the table at index 4 with a TableDeployBounced to the first wallet.
  const addBounce = (lt: bigint, queryId: bigint, hash: string): void =>
    addLobbyTransaction(fake, lt, {
      inMessageHash: hash,
      inMessage: { from: tableAt(4), body: BOUNCED_DEPLOY },
      outMessages: [{ to: firstWallet(), body: TableDeployBounced.toCell(TableDeployBounced.create({ queryId })) }]
    });

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#4 a lobby with next index 3 and no table wallet at index 1 lists indexes 0 and 2, then a TableOpened of index 3 adds a third table and its open result', async () => {
    setConsoleChain(fake, { nextIndex: 3, open: [0, 2] });
    setOpenTable(fake, tableAt(3));
    const { socket, first } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(42n, firstWallet(), 3)] });
    const second = await nextRead(socket);

    expect(first.tables).toEqual([tableAt(0).toRawString(), tableAt(2).toRawString()]);
    expect(second.tables).toEqual([0, 2, 3].map((index) => tableAt(index).toRawString()));
    expect(second.openResults).toEqual([{ kind: 'opened', queryId: '42', table: tableAt(3).toRawString() }]);
  });

  test('architecture#4 when toncenter answers a get method of an address with no account with 500, the first list skips that index', async () => {
    fake.failGetMethodsWithoutAccount = true;
    setConsoleChain(fake, { nextIndex: 3, open: [0, 2] });
    const { first } = await connectConsole();

    expect(first.tables).toEqual([tableAt(0).toRawString(), tableAt(2).toRawString()]);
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
    const openedAt = FAKE_START_MS - 3_000;
    addLobbyTransaction(fake, 20n, { inMessage: { from: w2, body: openTable(8n) }, outMessages: [{ to: w2, body: refusal(8n) }] });
    addLobbyTransaction(fake, 21n, { nowMs: openedAt, inMessage: { from: w3, body: openTable(9n) } });
    addBounce(22n, 10n, 'bounce-1');
    fake.transactions.push({ account: tableAt(4).toRawString(), hash: 'deploy', lt: 5n, nowMs: 0, inMessageHash: 'deploy-1', traceOf: 'bounce-1', exitCode: 9 });
    addLobbyTransaction(fake, 23n, { inMessage: { from: STRANGER, body: openTable(11n) }, outMessages: [{ to: STRANGER, body: refusal(11n) }] });
    const message = await nextRead(socket);

    expect(message.openResults).toEqual([
      { kind: 'refused', queryId: '8', exitCode: 1003 },
      { kind: 'accepted', queryId: '9', openedAt },
      { kind: 'bounced', queryId: '10', exitCode: 9 }
    ]);
  });

  test('architecture#4 a bounce whose failed table transaction is not indexed stops the fold at its lt, and 60 s later by the block time the fold gives it a null exit code and goes on', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    setOpenTable(fake, tableAt(2));
    setOpenTable(fake, tableAt(3));
    const { socket, first } = await connectConsole([firstWallet()]);
    addLobbyTransaction(fake, 20n, { events: [tableOpened(1n, firstWallet(), 2)] });
    addBounce(21n, 10n, 'bounce-1');
    addLobbyTransaction(fake, 22n, { events: [tableOpened(3n, firstWallet(), 3)] });
    const waiting = await nextRead(socket);
    const stillWaiting = await nextRead(socket);
    fake.blockTimeMs += BOUNCE_BOUND_MS + 1_000;
    const folded = await nextRead(socket);
    const later = await nextRead(socket);
    const opened = (queryId: string, index: number) => ({ kind: 'opened', queryId, table: tableAt(index).toRawString() });

    expect({ wallets: waiting.wallets, maintainer: waiting.maintainer }).toEqual({ wallets: first.wallets, maintainer: first.maintainer });
    expect([waiting, stillWaiting].map(({ tables, openResults }) => ({ tables, openResults }))).toEqual(
      [0, 1].map(() => ({ tables: [0, 2].map((index) => tableAt(index).toRawString()), openResults: [opened('1', 2)] }))
    );
    expect(folded.tables).toEqual([0, 2, 3].map((index) => tableAt(index).toRawString()));
    expect(folded.openResults).toEqual([opened('1', 2), { kind: 'bounced', queryId: '10', exitCode: null }, opened('3', 3)]);
    expect(later.openResults).toEqual(folded.openResults);
  });

  test('architecture#4 a failed read of GameLobby still sends the console message, with the stored table list and open results', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket, first } = await connectConsole([firstWallet()]);
    fake.failingAddresses.add(LOBBY_RAW);
    const message = await nextRead(socket);

    // One request reads GameLobby and the maintainer wallet, so its failure also gives lost contact.
    expect({ ...message, maintainer: first.maintainer }).toEqual(first);
    expect(message.maintainer.state).toBe('lost contact');
  });

  test('architecture#4 a bounce whose failed table transaction is not indexed gets a null exit code at the 12th try', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const { socket } = await connectConsole([firstWallet()]);
    addBounce(20n, 10n, 'bounce-1');
    const results: number[] = [];
    for (let read = 0; read < BOUNCE_TRIES; read += 1) {
      results.push((await nextRead(socket)).openResults.length);
    }

    expect(results).toEqual([...Array.from({ length: BOUNCE_TRIES - 1 }, () => 0), 1]);
  });

  test('architecture#4 a failed trace lookup of a bounce counts as a lookup with no table transaction: the fold keeps the transactions before it, and the 12th failed lookup gives a null exit code', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    setOpenTable(fake, tableAt(2));
    const { socket } = await connectConsole([firstWallet()]);
    addLobbyTransaction(fake, 20n, { events: [tableOpened(1n, firstWallet(), 2)] });
    addBounce(21n, 10n, 'bounce-1');
    fake.failingPaths.add('/api/v3/traces');
    const results: number[] = [];
    for (let read = 0; read < BOUNCE_TRIES; read += 1) {
      results.push((await nextRead(socket)).openResults.length);
    }

    expect(results).toEqual([...Array.from({ length: BOUNCE_TRIES - 1 }, () => 1), 2]);
  });

  test('architecture#4 the console object deletes an open result after the open bounce window also when the read of GameLobby fails', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const wallet = firstWallet();
    const { socket } = await connectConsole([wallet]);
    addLobbyTransaction(fake, 20n, {
      nowMs: fake.blockTimeMs - OPEN_WINDOW_MS + 10_000,
      inMessage: { from: wallet, body: openTable(1n) },
      outMessages: [{ to: wallet, body: refusal(1n) }]
    });
    const kept = await nextRead(socket);
    fake.failingAddresses.add(LOBBY_RAW);
    fake.blockTimeMs += 20_000;
    const pruned = await nextRead(socket);

    expect(kept.openResults).toEqual([{ kind: 'refused', queryId: '1', exitCode: 1003 }]);
    expect(pruned.openResults).toEqual([]);
  });

  test('architecture#4 the console object keeps an open result only inside the open bounce window after its lobby transaction', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    const wallet = firstWallet();
    const { socket } = await connectConsole([wallet]);
    addLobbyTransaction(fake, 20n, {
      nowMs: fake.blockTimeMs - OPEN_WINDOW_MS - 1_000,
      inMessage: { from: wallet, body: openTable(1n) },
      outMessages: [{ to: wallet, body: refusal(1n) }]
    });
    addLobbyTransaction(fake, 21n, { inMessage: { from: wallet, body: openTable(2n) }, outMessages: [{ to: wallet, body: refusal(2n) }] });
    const message = await nextRead(socket);

    expect(message.openResults).toEqual([{ kind: 'refused', queryId: '2', exitCode: 1003 }]);
  });

  test('architecture#4 a folded TableOpened of a new table wakes its table object one time, and that object reads the chain one time', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    setOpenTable(fake, tableAt(1));
    const { socket } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(1n, firstWallet(), 1)] });
    await nextRead(socket);
    const afterWake = requestsTo(fake, tableAt(1).toRawString(), GET_METHOD_PATH);
    await nextRead(socket);
    await nextRead(socket);

    // One read at the first start: get_version(), get_config() and the 4 getters of the copy.
    expect(afterWake).toBe(6);
    expect(requestsTo(fake, tableAt(1).toRawString(), GET_METHOD_PATH)).toBe(6);
    // A table of the getter list of the first start gets no wake: its one getter request is get_table_wallet().
    expect(requestsTo(fake, tableAt(0).toRawString(), GET_METHOD_PATH)).toBe(1);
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

  test('architecture#4 a relayed message to a table whose TableOpened the console object folded wakes its table object, with no target check request', async () => {
    setConsoleChain(fake, { nextIndex: 1, open: [0] });
    setOpenTable(fake, tableAt(3));
    setActiveWallet(fake, PLAYER.address, PLAYER.init);
    const { socket } = await connectConsole();
    addLobbyTransaction(fake, 20n, { events: [tableOpened(3n, PLAYER.address, 3)] });
    await nextRead(socket);
    const alarmBefore = await tableAlarm(tableAt(3));
    const getMethods = countOf(fake, GET_METHOD_PATH);
    const response = await exports.default.fetch('https://backend.test/relay', {
      method: 'POST',
      body: JSON.stringify({ boc: signedBocOf(PLAYER, [join(tableAt(3))]) })
    });

    expect(await response.json()).toEqual({ ok: true, hash: 'fake-hash-1' });
    // The relay asked the console object, so it read no getter for the target check.
    expect(countOf(fake, GET_METHOD_PATH)).toBe(getMethods);
    expect(alarmBefore).toBeNull();
    // The table object searches for the relayed message (architecture.md, *Chain reads*, time 2).
    expect(await tableAlarm(tableAt(3))).not.toBeNull();
  });
});
