// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import {
  BalanceChanged,
  BalanceChangedReason,
  PotChanged,
  UpkeepState
} from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { maintainerWalletOf } from '../src/wallet-object';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock, useInstantWaits } from './fake-clock';
import { addTableTransaction, EMPTY_TABLE, FAKE_CONFIG, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf, closeSockets, openTableSocket } from './sockets';
import { until } from './until';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';
import type { StateMessage } from '@stdg/backend-api';
import type { TableCopy } from '../src/table-fold';

const TABLE = addressOf(0x7a);
const TABLE_RAW = TABLE.toRawString();
const ALICE = addressOf(0xa1);
const BOB = addressOf(0xb0);
const READ_INTERVAL_MS = 2_000;
const DEFAULT_ALARM_MARGIN_MS = 1_500;
const FEE_PRICE_MAX_AGE_MS = 60_000;
const BUDGET_STEP_MS = 1_000;
const DEADLINE_S = FAKE_START_MS / 1000 + 60;
const CONFIG_PATH = '/api/v2/getConfigParam';
const BLOCK_TIME_PATH = '/api/v3/masterchainInfo';

const MAINTAINER = maintainerWalletOf(env.MAINTAINER_SECRET_KEY).wallet.address.toRawString();

// `exports` gives a typed namespace of the own Durable Object class. `env.TABLES` has no class type.
const tableStub = () => exports.TableObject.getByName(TABLE_RAW);

const storedCopyOf = (): Promise<TableCopy | undefined> =>
  runInDurableObject(tableStub(), (_, state) => state.storage.get<TableCopy>('copy'));

// The storage keys of the table object, with no key of the fee price cache or of the read times.
const storedKeys = (): Promise<string[]> =>
  runInDurableObject(tableStub(), async (_, state) =>
    [...(await state.storage.list()).keys()].filter((key) => ['copy', 'status', 'version', 'config', 'failed'].includes(key))
  );

const alarmOf = (): Promise<number | null> => runInDurableObject(tableStub(), (_, state) => state.storage.getAlarm());

const turnOfAlice: FakeTableState = {
  seats: [
    { seatKey: 1, player: ALICE, timeoutCount: 0 },
    { seatKey: 2, player: BOB, timeoutCount: 1 }
  ],
  balances: [[ALICE, 900n]],
  pot: 100n,
  roundId: 3n,
  turn: { player: ALICE, gate1: 4, gate2: 9, deadlineS: DEADLINE_S }
};

const configReads = (fake: FakeTonApi): number => fake.requests.filter(({ path }) => path === CONFIG_PATH).length;

// Opens the WebSocket of the table and reads the hello and the first state message.
const connect = async () => {
  const socket = await openTableSocket(TABLE);
  await socket.next();
  const first = (await socket.next()) as StateMessage;

  return { socket, first };
};

describe('table object', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    setTableGetters(fake, TABLE_RAW, EMPTY_TABLE);
    addTableTransaction(fake, TABLE_RAW, 10n);
  });

  afterEach(() => {
    closeSockets();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('architecture#4 at its first start the table object reads the state from the getters, then folds the later events', async () => {
    setTableGetters(fake, TABLE_RAW, turnOfAlice);
    // The getters already hold the events up to lt 10, so a fold of this event would be a second application.
    fake.transactions.splice(0, fake.transactions.length);
    addTableTransaction(fake, TABLE_RAW, 10n, [PotChanged.toCell(PotChanged.create({ pot: 999n }))]);
    const { socket, first } = await connect();
    addTableTransaction(fake, TABLE_RAW, 12n, [
      BalanceChanged.toCell(BalanceChanged.create({ player: BOB, balance: 50n, reason: BalanceChangedReason.Deposit })),
      PotChanged.toCell(PotChanged.create({ pot: 150n }))
    ]);
    await advanceBy(READ_INTERVAL_MS, [tableStub()]);
    const second = (await socket.next()) as StateMessage;

    expect(first.table).toEqual({
      seats: [
        { seatKey: 1, player: ALICE.toRawString(), paid: true, pendingSkip: false, timeoutCount: 0 },
        { seatKey: 2, player: BOB.toRawString(), paid: true, pendingSkip: false, timeoutCount: 1 }
      ],
      balances: [{ player: ALICE.toRawString(), balance: '900' }],
      pot: '100',
      roundId: '3',
      turn: { seatKey: 1, player: ALICE.toRawString(), gate1: 4, gate2: 9, deadline: DEADLINE_S * 1000 }
    });
    expect(second.table).toMatchObject({
      balances: [
        { player: ALICE.toRawString(), balance: '900' },
        { player: BOB.toRawString(), balance: '50' }
      ],
      pot: '150'
    });
  });

  test('architecture#4 with one connected browser the table object reads about every 2 s and sends a state message after each read, and after the disconnect with no turn deadline it sets no alarm and makes no read', async () => {
    const { socket, first } = await connect();

    expect(await alarmOf()).toBe(FAKE_START_MS + READ_INTERVAL_MS);

    fake.blockTimeMs = first.blockTime + READ_INTERVAL_MS;
    const before = fake.requests.length;

    expect(await advanceBy(READ_INTERVAL_MS, [tableStub()])).toBe(1);
    expect(await socket.next()).toMatchObject({ kind: 'state', tableStatus: 'ready', blockTime: fake.blockTimeMs });
    // The account of the table and the block time. The fee prices come from the cache.
    expect(fake.requests.slice(before).map(({ path }) => path)).toEqual(['/api/v3/accountStates', '/api/v3/masterchainInfo']);
    expect(await alarmOf()).toBe(FAKE_START_MS + 2 * READ_INTERVAL_MS);

    socket.close();
    await until(async () => (await alarmOf()) === null);
    const afterClose = fake.requestCount;

    expect(await advanceBy(10 * READ_INTERVAL_MS, [tableStub()])).toBe(0);
    expect(fake.requestCount).toBe(afterClose);
  });

  test('architecture#4 with no connected browser and a pending turn deadline the table object makes no read until the alarm of the deadline', async () => {
    setTableGetters(fake, TABLE_RAW, turnOfAlice);
    await tableStub().wake(null);
    const deadlineAlarm = DEADLINE_S * 1000 + DEFAULT_ALARM_MARGIN_MS;

    expect(await alarmOf()).toBe(deadlineAlarm);

    const before = fake.requests.length;

    expect(await advanceTo(deadlineAlarm - 1, [tableStub()])).toBe(0);
    expect(fake.requests).toHaveLength(before);
    expect(await advanceTo(deadlineAlarm, [tableStub()])).toBe(1);
    expect(fake.requests.slice(before).map(({ path }) => path)).toEqual(
      expect.arrayContaining(['/api/v3/accountStates', '/api/v3/masterchainInfo'])
    );
  });

  test('architecture#4 the state message holds the block time, the fee prices and a maintainer field with no address, no balance and no Timeout count, and the reads send no request for the maintainer wallet', async () => {
    const { socket, first } = await connect();
    await advanceBy(READ_INTERVAL_MS, [tableStub()]);
    const second = (await socket.next()) as StateMessage;

    [first, second].forEach((state) => {
      expect(state).toMatchObject({
        kind: 'state',
        blockTime: fake.blockTimeMs,
        feePrices: {
          gas: { flatGasLimit: '100', flatGasPrice: '6667', gasPrice: '4369067' },
          forward: { lumpPrice: '66667', bitPrice: '4369067', cellPrice: '436906667' }
        }
      });
      expect(state.maintainer).toStrictEqual({ lastTimeout: null, timeoutFailing: null });
    });
    expect(fake.requests.filter(({ address }) => address === MAINTAINER)).toEqual([]);
  });

  test('architecture#10 a table object whose stored copy has no next seat key reads it as the lower bound and stores the full copy after its next read', async () => {
    await tableStub().wake(null);
    const { nextSeatKey: _, ...older } = {
      ...(await storedCopyOf()),
      seats: [
        { seatKey: 1, player: ALICE.toRawString(), paid: false, pendingSkip: false, timeoutCount: 0 },
        { seatKey: 4, player: BOB.toRawString(), paid: false, pendingSkip: false, timeoutCount: 0 }
      ]
    } as TableCopy;
    await runInDurableObject(tableStub(), (_instance, state) => state.storage.put('copy', older));

    expect(await storedCopyOf()).not.toHaveProperty('nextSeatKey');

    addTableTransaction(fake, TABLE_RAW, 12n, [PotChanged.toCell(PotChanged.create({ pot: 120n }))]);
    await tableStub().wake(null);

    expect(await storedCopyOf()).toMatchObject({ pot: 120n, nextSeatKey: 5 });
  });

  test('architecture#4 a read that ends after a later read stores no older copy, so the last applied lt does not decrease and the deadline alarm stays', async () => {
    await tableStub().wake(null);
    addTableTransaction(fake, TABLE_RAW, 12n, [PotChanged.toCell(PotChanged.create({ pot: 120n }))]);
    const release = fake.holdNextRequest('/api/v3/transactions');
    const slowRead = tableStub().wake(null);
    await until(() => fake.requests.some(({ path }) => path === '/api/v3/transactions'));
    addTableTransaction(fake, TABLE_RAW, 14n, [
      UpkeepState.toCell(UpkeepState.create({ roundId: 1n, playerOnTurn: ALICE, turnDeadline: BigInt(DEADLINE_S) }))
    ]);
    await tableStub().wake(null);
    release();
    await slowRead;

    expect(await storedCopyOf()).toMatchObject({ lastLt: 14n, turnDeadlineMs: DEADLINE_S * 1000 });
    expect(await alarmOf()).toBe(DEADLINE_S * 1000 + DEFAULT_ALARM_MARGIN_MS);
  });

  test('architecture#4 a read that ends after a later read sends no older state, so the last state message holds the copy of the highest lt', async () => {
    const { socket } = await connect();
    addTableTransaction(fake, TABLE_RAW, 12n, [PotChanged.toCell(PotChanged.create({ pot: 120n }))]);
    const blockTimeReads = fake.requests.filter(({ path }) => path === '/api/v3/masterchainInfo').length;
    const release = fake.holdNextRequest('/api/v3/masterchainInfo');
    // The slow read stores the copy of lt 12, then waits for the block time.
    const slowRead = tableStub().wake(null);
    await until(() => fake.requests.filter(({ path }) => path === '/api/v3/masterchainInfo').length > blockTimeReads);
    addTableTransaction(fake, TABLE_RAW, 14n, [PotChanged.toCell(PotChanged.create({ pot: 140n }))]);
    await tableStub().wake(null);
    release();
    await slowRead;
    const fast = (await socket.next()) as StateMessage;
    const last = (await socket.next()) as StateMessage;

    expect([fast, last].map(({ table }) => (table === null ? null : table.pot))).toEqual(['140', '140']);
  });

  test('architecture#4 the table object reads the fee prices at most one time each 60 s, in the 1 s step after the read that spent the request budget', async () => {
    await connect();

    expect(configReads(fake)).toBe(2);

    await advanceTo(FAKE_START_MS + FEE_PRICE_MAX_AGE_MS - READ_INTERVAL_MS, [tableStub()]);

    expect(configReads(fake)).toBe(2);

    // The read takes the account and the block time: the budget step of 2 has no room for a parameter.
    await advanceTo(FAKE_START_MS + FEE_PRICE_MAX_AGE_MS, [tableStub()]);

    expect(configReads(fake)).toBe(2);

    await advanceTo(FAKE_START_MS + FEE_PRICE_MAX_AGE_MS + BUDGET_STEP_MS, [tableStub()]);

    expect(configReads(fake)).toBe(4);
  });

  test('architecture#4 the state message of a ready table holds the config and the version, with one get_config request, and an out-of-date table has a version and a null config', async () => {
    const { socket, first } = await connect();
    await advanceBy(READ_INTERVAL_MS, [tableStub()]);
    const second = (await socket.next()) as StateMessage;
    const { blind, turnTime, deckCount, minPlayers, maxSeats } = FAKE_CONFIG;

    [first, second].forEach((state) => {
      expect(state.config).toEqual({ blind: blind.toString(), turnTime, deckCount, minPlayers, maxSeats });
      expect(state.version).toEqual({ major: 0, minor: 1, patch: 0 });
    });
    const tableMethods = fake.requests.filter(({ address }) => address === TABLE_RAW).map(({ method }) => method);
    expect(tableMethods.filter((method) => method === 'get_config')).toHaveLength(1);
    // One get_version of the Worker before the table object, and one at the first start of the table object.
    expect(tableMethods.filter((method) => method === 'get_version')).toHaveLength(2);

    socket.close();
    await reset();
    setTableGetters(fake, TABLE_RAW, turnOfAlice, [0, 0, 5]);
    const configsBefore = fake.requests.filter(({ method }) => method === 'get_config').length;
    const { first: outOfDate } = await connect();

    expect(outOfDate).toMatchObject({ tableStatus: 'outOfDate', config: null, version: { major: 0, minor: 0, patch: 5 } });
    expect(fake.requests.filter(({ method }) => method === 'get_config')).toHaveLength(configsBefore);
  });

  test('architecture#4 a get_config that fails at the first start closes the table WebSocket with 4001 and stores no copy, no config and no version, and the next connect loads the table', async () => {
    useInstantWaits();
    fake.rateLimitMethod('get_config', 5);
    const socket = await openTableSocket(TABLE);
    await socket.next();

    expect(await socket.closed).toEqual({ code: 4001, reason: 'readFailed' });
    expect(await storedKeys()).toEqual([]);

    const { first } = await connect();

    expect(first.table).not.toBeNull();
    expect(first.config).not.toBeNull();
    expect(first.version).toEqual({ major: 0, minor: 1, patch: 0 });
  });

  test('architecture#4 a failed read after the first start keeps the table WebSocket open, and the next read sends a state message', async () => {
    const { socket } = await connect();
    fake.failingPaths.add(BLOCK_TIME_PATH);
    await advanceBy(READ_INTERVAL_MS, [tableStub()]);
    fake.failingPaths.delete(BLOCK_TIME_PATH);
    await advanceBy(READ_INTERVAL_MS, [tableStub()]);

    expect(await socket.next()).toMatchObject({ kind: 'state', tableStatus: 'ready' });
  });

  test('versioning#3 a table whose MINOR is lower than the MINOR of the backend is out of date and gets no table state', async () => {
    setTableGetters(fake, TABLE_RAW, turnOfAlice, [0, 0, 5]);
    const { socket, first } = await connect();
    await advanceBy(READ_INTERVAL_MS, [tableStub()]);
    const second = (await socket.next()) as StateMessage;

    [first, second].forEach((state) => {
      expect(state).toMatchObject({ kind: 'state', table: null, tableStatus: 'outOfDate', blockTime: fake.blockTimeMs });
    });
  });
});
