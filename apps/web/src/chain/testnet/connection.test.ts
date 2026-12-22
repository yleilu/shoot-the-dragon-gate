import { describe, expect, test } from 'bun:test';
import { UNIT } from '../../game/format';
import { CLIENT_VERSION } from '../../version';
import type { TableView } from '../types';
import {
  START_MS,
  TABLE_A,
  TABLE_B,
  consoleMessage,
  helloAddresses,
  lastSocket,
  openConsoleChannel,
  startTestnetChain,
  stateMessage,
  tableState,
} from './test-support';
import type { TestnetTestChain } from './test-support';
import { playedRound, skippedTurn, timeoutRemoval } from './fake-events';
import { withNewEvents } from './recent';

const OTHER_MINOR = '0.2.0';

const tableOf = ({ chain }: TestnetTestChain, address: string): TableView => {
  const table = chain.snapshot().tables.find((view) => view.address === address);
  if (table === undefined) {
    throw new Error(`The snapshot has no table ${address}`);
  }

  return table;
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
    // The socket opens 5 s after the start: the 10 s start at the open, not at the start of the chain.
    testnet.time.advance(5_000);
    expect(testnet.chain.snapshot().maintainer.state).toBe('connecting');
    lastSocket(testnet, '/console').openWith();

    testnet.time.advance(9_999);
    expect(testnet.chain.snapshot().maintainer.state).toBe('connecting');
    testnet.time.advance(1);
    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });

  test('demo#6 with no backend the maintainer state is connecting, and lost contact 10 s after the first connect attempt', async () => {
    const testnet = await startTestnetChain();

    testnet.time.advance(9_999);
    expect(testnet.chain.snapshot().maintainer.state).toBe('connecting');
    testnet.time.advance(1);
    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });

  test('demo#6 lost contact comes exactly 10 s after a console message off the 1 s boundary', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    testnet.time.advance(1_500);
    lastSocket(testnet, '/console').receive(consoleMessage());

    testnet.time.advance(9_999);
    expect(testnet.chain.snapshot().maintainer.state).toBe('ok');
    testnet.time.advance(1);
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
    expect(table.outOfDateVersion).toBeNull();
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

    expect(tableOf(testnet, TABLE_A)).toMatchObject({ ready: true, compatible: false, config: null, outOfDateVersion: '0.0.5' });
    expect(await testnet.chain.join('Alice', TABLE_A)).toEqual({
      ok: false,
      code: '-1',
      name: 'VersionMismatch',
      tableVersion: '0.0',
      consoleVersion: '0.1',
    });
  });
});

describe('testnet chain connection, chain time', () => {
  // A turn of Alice whose deadline is 3 s after the start.
  const turnState = (alice: string) =>
    stateMessage({ table: tableState({ turn: { seatKey: 1, player: alice, gate1: 4, gate2: 9, deadline: START_MS + 3_000 } }) });

  test('architecture#4 with no message the chain time moves with the browser clock, so the countdown and the expired check move', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const [alice = ''] = helloAddresses(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.receive(turnState(alice));
    const { deadline } = tableOf(testnet, TABLE_A).turn ?? { deadline: 0 };

    testnet.time.advance(2_999);
    expect(testnet.chain.snapshot().chainTime).toBe(START_MS / 1e3 + 2);
    expect(testnet.chain.snapshot().chainTime >= deadline).toBe(false);
    testnet.time.advance(1);
    expect(testnet.chain.snapshot().chainTime).toBe(deadline);
  });

  test('architecture#4 the chain time keeps the offset of the browser clock from the block time', async () => {
    const testnet = await startTestnetChain();
    const socket = lastSocket(testnet, '/console');
    socket.openWith();
    // The browser clock is 30 s ahead of the chain.
    socket.receive(consoleMessage({ blockTime: START_MS - 30_000 }));

    expect(testnet.chain.snapshot().chainTime).toBe(START_MS / 1e3 - 30);
    testnet.time.advance(5_000);
    expect(testnet.chain.snapshot().chainTime).toBe(START_MS / 1e3 - 25);
  });

  test('architecture#4 the chain time moves while a table channel waits for its reopen, and an older block time does not move it back', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.closeWith(4001, 'readFailed');

    testnet.time.advance(4_000);
    expect(testnet.chain.snapshot().chainTime).toBe(START_MS / 1e3 + 4);

    lastSocket(testnet, '/console').receive(consoleMessage({ blockTime: START_MS + 1_000 }));
    expect(testnet.chain.snapshot().chainTime).toBe(START_MS / 1e3 + 4);
    testnet.time.advance(4_000);
    // The new offset is 3 s behind the old one: the chain time waits for it, and does not move back.
    expect(testnet.chain.snapshot().chainTime).toBe(START_MS / 1e3 + 5);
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

  test('demo#7 the recent events of the state messages give the round history, newest first, and an event that comes again adds no entry', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const [alice = '', bob = ''] = helloAddresses(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    const round = playedRound({ lt: 10, roundId: 2, player: alice, gate1: 1, gate2: 12, hitCard: 5, bet: UNIT });
    // A RoundEnded whose RoundStarted dropped from the recent events gives no entry.
    const [, earlierEnd] = playedRound({ lt: 4, roundId: 1, player: bob, gate1: 1, gate2: 12, hitCard: 5, bet: UNIT });

    socket.receive(stateMessage({ events: [...(earlierEnd === undefined ? [] : [earlierEnd]), ...round] }));
    socket.receive(stateMessage({ events: [...round, skippedTurn(12, bob), timeoutRemoval(13, bob)] }));

    expect(tableOf(testnet, TABLE_A).history.map(({ kind, seq, player }) => ({ kind, seq, player }))).toEqual([
      { kind: 'removal', seq: 3, player: 'Bob' },
      { kind: 'skip', seq: 2, player: 'Bob' },
      { kind: 'round', seq: 1, player: 'Alice' },
    ]);
    expect(tableOf(testnet, TABLE_A).history[2]).toMatchObject({ roundId: 2n, gate1: 1, gate2: 12, hitCard: 5, outcome: 'win', amount: UNIT });
  });

  test('demo#8 a close with 4001 marks the table read failure, the console opens the channel again 10 s later, and the next state message clears the mark', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const path = `/tables/${TABLE_A}`;
    const first = lastSocket(testnet, path);
    first.openWith();
    first.receive(stateMessage());

    first.closeWith(4001, 'readFailed');
    const afterClose = tableOf(testnet, TABLE_A).readFailed;
    testnet.time.advance(10_000);
    const second = lastSocket(testnet, path);
    second.openWith();
    const afterHello = tableOf(testnet, TABLE_A).readFailed;
    second.receive(stateMessage());

    expect({ afterClose, afterHello, reopened: testnet.socketsOf(path).length }).toEqual({ afterClose: true, afterHello: true, reopened: 2 });
    expect(tableOf(testnet, TABLE_A).readFailed).toBe(false);
  });

  test('demo#8 a close with 4000 marks no table read failure', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.receive(stateMessage({ table: null, tableStatus: 'notReady' }));

    socket.closeWith(4000, 'notReady');

    expect(tableOf(testnet, TABLE_A).readFailed).toBe(false);
  });

  test('demo#6 a close of the console channel before a console message gives lost contact at once', async () => {
    const testnet = await startTestnetChain();
    const socket = lastSocket(testnet, '/console');
    socket.openWith();

    socket.closeWith(4001, 'readFailed');

    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });

  test('demo#6 an open console channel before a console message keeps the state connecting', async () => {
    const testnet = await startTestnetChain();
    lastSocket(testnet, '/console').openWith();

    expect(testnet.chain.snapshot().maintainer.state).toBe('connecting');
  });

  test('demo#8 an event that comes again with the relay hash keeps the relay hash, and adds no entry', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const [alice = ''] = helloAddresses(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    const round = playedRound({ lt: 10, roundId: 2, player: alice, gate1: 1, gate2: 12, hitCard: 5, bet: UNIT });

    socket.receive(stateMessage({ events: round }));
    socket.receive(stateMessage({ events: round.map((event) => ({ ...event, hash: 'relay-hash' })) }));

    expect(tableOf(testnet, TABLE_A).history).toHaveLength(1);
    expect(withNewEvents(withNewEvents([], round), round.map((event) => ({ ...event, hash: 'relay-hash' }))).map(({ hash }) => hash)).toEqual([
      'relay-hash',
      'relay-hash',
    ]);
  });

  test('demo#6 a close of the console channel after a console message keeps the maintainer state until the 10 s rule', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, '/console');

    socket.closeWith(1006, '');
    const afterClose = testnet.chain.snapshot().maintainer.state;
    testnet.time.advance(10_000);

    expect(afterClose).toBe('ok');
    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });

  test('demo#6 a close of the console channel with 4001 after a console message gives lost contact at once', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);

    lastSocket(testnet, '/console').closeWith(4001, 'readFailed');

    expect(testnet.chain.snapshot().maintainer.state).toBe('lost contact');
  });
});

const START_SECONDS = START_MS / 1e3;

describe('testnet chain connection, table channel state', () => {
  test('demo#6 a state message sets live true, and a table channel close sets live false and keeps lastUpdate', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.receive(stateMessage());

    expect(testnet.chain.snapshot().tableChannels.get(TABLE_A)).toEqual({ live: true, lastUpdate: START_SECONDS, paused: false });

    socket.closeWith(1006, '');

    expect(testnet.chain.snapshot().tableChannels.get(TABLE_A)).toEqual({ live: false, lastUpdate: START_SECONDS, paused: false });
  });

  test('demo#6 the next state message sets live true', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.receive(stateMessage());
    socket.closeWith(1006, '');
    testnet.time.advance(10_000);

    const reopened = lastSocket(testnet, `/tables/${TABLE_A}`);
    reopened.openWith();
    expect(testnet.chain.snapshot().tableChannels.get(TABLE_A)?.live).toBe(false);
    reopened.receive(stateMessage({ blockTime: START_MS + 10_000 }));

    expect(testnet.chain.snapshot().tableChannels.get(TABLE_A)).toEqual({ live: true, lastUpdate: START_SECONDS + 10, paused: false });
  });

  test('demo#6 a close before the first message keeps lastUpdate null', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();

    expect(testnet.chain.snapshot().tableChannels.has(TABLE_A)).toBe(false);
    socket.closeWith(1006, '');

    expect(testnet.chain.snapshot().tableChannels.get(TABLE_A)).toEqual({ live: false, lastUpdate: null, paused: false });
  });
});

describe('testnet chain connection, console channel state', () => {
  test('demo#6 a console message sets live true, and a console channel close sets live false and keeps lastUpdate', async () => {
    const testnet = await startTestnetChain();
    expect(testnet.chain.snapshot().consoleChannel).toBeNull();
    openConsoleChannel(testnet);

    expect(testnet.chain.snapshot().consoleChannel).toEqual({ live: true, lastUpdate: START_SECONDS, paused: false });

    lastSocket(testnet, '/console').closeWith(1006, '');

    expect(testnet.chain.snapshot().consoleChannel).toEqual({ live: false, lastUpdate: START_SECONDS, paused: false });
  });

  test('demo#6 the next console message sets live true', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet);
    lastSocket(testnet, '/console').closeWith(1006, '');
    testnet.time.advance(10_000);

    const reopened = lastSocket(testnet, '/console');
    reopened.openWith();
    expect(testnet.chain.snapshot().consoleChannel?.live).toBe(false);
    reopened.receive(consoleMessage({ blockTime: START_MS + 10_000 }));

    expect(testnet.chain.snapshot().consoleChannel).toEqual({ live: true, lastUpdate: START_SECONDS + 10, paused: false });
  });

  test('demo#6 a close before the first message keeps lastUpdate null', async () => {
    const testnet = await startTestnetChain();
    lastSocket(testnet, '/console').openWith();

    expect(testnet.chain.snapshot().consoleChannel).toBeNull();
    lastSocket(testnet, '/console').closeWith(1006, '');

    expect(testnet.chain.snapshot().consoleChannel).toEqual({ live: false, lastUpdate: null, paused: false });
  });
});
