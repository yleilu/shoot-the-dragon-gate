import { describe, expect, test } from 'bun:test';
import type { ConsoleHello } from '@stdg/backend-api';
import { UNIT } from '../../game/format';
import { CLIENT_VERSION } from '../../version';
import type { TableView } from '../types';
import {
  START_MS,
  TABLE_A,
  TABLE_B,
  consoleMessage,
  lastSocket,
  startTestnetChain,
  stateMessage,
  tableState,
} from './test-support';
import type { TestnetTestChain } from './test-support';

const OTHER_MINOR = '0.2.0';

const tableOf = ({ chain }: TestnetTestChain, address: string): TableView => {
  const table = chain.snapshot().tables.find((view) => view.address === address);
  if (table === undefined) {
    throw new Error(`The snapshot has no table ${address}`);
  }

  return table;
};

/** The addresses of the console hello that the console sent on its channel. */
const helloAddresses = (test: TestnetTestChain): readonly string[] => {
  const [first] = lastSocket(test, '/console').sent;
  if (first === undefined) {
    throw new Error('The console sent no hello');
  }
  const hello: ConsoleHello = JSON.parse(first);

  return hello.addresses;
};

/** Opens the console channel and sends one console message with one wallet entry for each hello address. */
const openConsoleChannel = (test: TestnetTestChain, tables: readonly string[] = [TABLE_A]): void => {
  const socket = lastSocket(test, '/console');
  socket.openWith();
  const wallets = helloAddresses(test).map((address, index) => ({
    address,
    seqno: index,
    ton: `${index + 1}000000000`,
    dgs: `${(index + 1) * 10}000000000`,
  }));
  socket.receive(consoleMessage({ tables, wallets }));
};

describe('testnet chain connection, console channel', () => {
  test('demo#3 the console hello holds 5 wallet addresses, and a console message gives the tables, the wallet balances and the maintainer status', async () => {
    const testnet = await startTestnetChain();

    openConsoleChannel(testnet, [TABLE_A, TABLE_B]);

    const { mode, tables, players, maintainer, chainTime } = testnet.chain.snapshot();
    expect(helloAddresses(testnet)).toHaveLength(5);
    expect(mode).toBe('testnet');
    expect(chainTime).toBe(START_MS / 1e3);
    expect(tables.map(({ address, isTestTable }) => ({ address, isTestTable }))).toEqual([
      { address: TABLE_A, isTestTable: false },
      { address: TABLE_B, isTestTable: false },
    ]);
    expect(players.map(({ name, ton, dgs }) => ({ name, ton, dgs }))).toEqual([
      { name: 'Alice', ton: UNIT, dgs: 10n * UNIT },
      { name: 'Bob', ton: 2n * UNIT, dgs: 20n * UNIT },
      { name: 'Carol', ton: 3n * UNIT, dgs: 30n * UNIT },
      { name: 'Dave', ton: 4n * UNIT, dgs: 40n * UNIT },
      { name: 'Erin', ton: 5n * UNIT, dgs: 50n * UNIT },
    ]);
    expect(maintainer).toEqual({ address: `0:${'c'.repeat(64)}`, ton: 5n * UNIT, timeoutsSent: 2, state: 'ok' });
    expect(testnet.chain.testControls).toBeNull();
  });

  test('demo#3 the console opens one table channel for each lobby table', async () => {
    const testnet = await startTestnetChain();

    openConsoleChannel(testnet, [TABLE_A, TABLE_B]);

    expect(testnet.socketsOf(`/tables/${TABLE_A}`)).toHaveLength(1);
    expect(testnet.socketsOf(`/tables/${TABLE_B}`)).toHaveLength(1);
  });

  test('demo#6 before the first console message the maintainer state is connecting, and lost contact 10 s after the channel opened', async () => {
    const testnet = await startTestnetChain();

    expect(testnet.chain.snapshot().maintainer.state).toBe('connecting');
    testnet.time.advance(9_000);
    expect(testnet.chain.snapshot().maintainer.state).toBe('connecting');
    testnet.time.advance(1_000);
    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });

  test('demo#6 with no console message the maintainer state stays at 9 s and is lost contact at 10 s', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);

    testnet.time.advance(9_000);
    expect(testnet.chain.snapshot().maintainer.state).toBe('ok');

    testnet.time.advance(1_000);
    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });

  test('demo#6 a new console message ends the lost contact of the 10 s rule', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    testnet.time.advance(10_000);

    lastSocket(testnet, '/console').receive(consoleMessage({ maintainer: { ...consoleMessage().maintainer, state: 'low' } }));

    expect(testnet.chain.snapshot().maintainer.state).toBe('low');
  });

  test('demo#6 the state lost contact of a console message shows as it is', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);

    lastSocket(testnet, '/console').receive(consoleMessage({ maintainer: { ...consoleMessage().maintainer, state: 'lost contact' } }));

    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });
});

describe('testnet chain connection, table channel', () => {
  test('demo#3 a state message gives the seats by player name, the turn deadline in seconds and the last Timeout of the maintainer field', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const [alice = '', bob = ''] = helloAddresses(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();

    socket.receive(
      stateMessage({
        table: tableState({
          seats: [
            { seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 },
            { seatKey: 2, player: bob, paid: true, pendingSkip: true, timeoutCount: 1 },
          ],
          balances: [{ player: alice, balance: '5000000000' }],
          pot: '2000000000',
          roundId: '7',
          turn: { seatKey: 1, player: alice, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
        }),
        maintainer: { lastTimeout: { roundId: '6', sentAt: START_MS - 5_000, state: 'sent' }, timeoutFailing: null },
      }),
    );

    const table = tableOf(testnet, TABLE_A);
    expect(table.ready).toBe(true);
    expect(table.compatible).toBe(true);
    expect(table.config).toEqual({ blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6, version: '0.1.0' });
    expect(table.seats.map(({ player }) => player)).toEqual(['Alice', 'Bob']);
    expect(table.balances.get(alice)).toBe(5n * UNIT);
    expect(table.pot).toBe(2n * UNIT);
    expect(table.roundId).toBe(7n);
    expect(table.turn).toEqual({ seatKey: 1, player: 'Alice', gate1: 2, gate2: 30, deadline: START_MS / 1e3 + 30 });
    expect(table.skipMarks).toEqual(new Set(['Bob']));
    expect(table.lastTimeout).toEqual({ roundId: 6n, state: 'sent' });
    expect(table.timeoutFailing).toBeNull();
  });

  test('demo#6 a maintainer field with Timeout failing gives the exit code on the table view', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();

    socket.receive(stateMessage({ maintainer: { lastTimeout: null, timeoutFailing: { exitCode: 1100 } } }));

    expect(tableOf(testnet, TABLE_A).timeoutFailing).toEqual({ exitCode: 1100 });
    expect(testnet.chain.snapshot().maintainer.state).toBe('ok');
  });

  test('versioning#3 a notReady state and the close 4000 show the table as not ready, and the console opens the channel again 10 s later', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const path = `/tables/${TABLE_A}`;
    const socket = lastSocket(testnet, path);
    socket.openWith();

    socket.receive(stateMessage({ table: null, tableStatus: 'notReady' }));
    socket.closeWith(4000, 'notReady');

    expect(tableOf(testnet, TABLE_A).ready).toBe(false);
    testnet.time.advance(9_999);
    expect(testnet.socketsOf(path)).toHaveLength(1);
    testnet.time.advance(1);
    expect(testnet.socketsOf(path)).toHaveLength(2);
  });

  test('versioning#3 an outOfDate table is not compatible, and a Join gives -1 VersionMismatch with the table version of the state message', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();

    socket.receive(stateMessage({ table: null, tableStatus: 'outOfDate', config: null, version: { major: 0, minor: 0, patch: 5 } }));

    expect(tableOf(testnet, TABLE_A)).toMatchObject({ ready: true, compatible: false, config: null });
    expect(await testnet.chain.join('Alice', TABLE_A)).toEqual({
      ok: false,
      code: '-1',
      name: 'VersionMismatch',
      tableVersion: '0.0',
      consoleVersion: '0.1',
    });
  });
});

describe('testnet chain connection, version of the backend', () => {
  test('versioning#3 a table channel with a backend of a different MINOR makes the table not compatible, and a Join gives -1 BackendVersionMismatch', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith(OTHER_MINOR);
    socket.receive(stateMessage());

    const result = await testnet.chain.join('Alice', TABLE_A);

    expect(tableOf(testnet, TABLE_A).compatible).toBe(false);
    expect(result).toEqual({ ok: false, code: '-1', name: 'BackendVersionMismatch', backendVersion: '0.2', consoleVersion: '0.1' });
  });

  test('versioning#3 a console channel with a backend of a different MINOR makes each table not compatible', async () => {
    const testnet = await startTestnetChain();
    const consoleSocket = lastSocket(testnet, '/console');
    consoleSocket.openWith(OTHER_MINOR);
    consoleSocket.receive(consoleMessage());
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.receive(stateMessage());

    expect(tableOf(testnet, TABLE_A).compatible).toBe(false);
    expect(await testnet.chain.join('Alice', TABLE_A)).toMatchObject({ code: '-1', name: 'BackendVersionMismatch', backendVersion: '0.2' });
  });

  test('versioning#3 backends of the version of the console make the table compatible', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith(CLIENT_VERSION);
    socket.receive(stateMessage());

    expect(tableOf(testnet, TABLE_A).compatible).toBe(true);
  });
});
