// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { SeatAdded } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { RelayedSearch } from '../src/chain-search';
import { relayBoc } from '../src/relay';
import { tonApiOf } from '../src/ton-api';
import { advanceBy, FAKE_START_MS, useFakeClock } from './fake-clock';
import { setJettonWallet } from './fake-lobby';
import { setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { signedBocOf } from './player-wallet';
import {
  alarmOf,
  countOf,
  deposit,
  depsOf,
  JETTON_MASTER,
  join,
  PLAYER,
  PLAYER_JETTON_WALLET,
  READ_PATH,
  SEARCH_PATH,
  setRelayChain,
  TABLE,
  TABLE_JETTON_WALLET,
  TABLE_RAW,
  traceOfRelayed,
  TURN_DEADLINE_ALARM_MS,
  turnStarted
} from './relay-fixtures';
import { closeSockets, openTableSocket } from './sockets';
import type { StateMessage } from '@stdg/backend-api';
import type { FakeTonApi } from './fake-ton-api';

// The search for a relayed message (architecture.md, *Chain reads*, time 2). Each test uses a table
// whose TableOpened the backend knows, with no connected browser unless the test connects one.

const SEARCH_INTERVAL_MS = 3_000;
const EXPIRY_MS = 60_000;
// The search ends 7 s after the expiry time, 3 s before the console shows R3.
const SEARCH_GRACE_MS = 7_000;
const LATE_TRACE_MS = 5_000;
const STEP_MS = 1_000;
const RELAY_HASH = 'fake-hash-1';
const BALANCE_ERROR = 47;
const JOIN_BELOW_BLIND = 1203;

const stubs = () => [exports.TableObject.getByName(TABLE_RAW)];

// The first load of the table, as when a browser opened the table before the relay. A first load folds
// no transaction before it.
const loadTable = async (): Promise<void> => {
  await exports.TableObject.getByName(TABLE_RAW).wake(null);
};

// The first state message of a new browser of the table.
const firstState = async (): Promise<StateMessage> => {
  const socket = await openTableSocket(TABLE);
  await socket.next();

  return (await socket.next()) as StateMessage;
};

describe('search for a relayed message', () => {
  let fake: FakeTonApi;

  // Moves the fake clock 1 s at a time to `ms` after the start, and runs each due alarm.
  const stepTo = async (ms: number): Promise<void> => {
    while (Date.now() < FAKE_START_MS + ms) {
      await advanceBy(STEP_MS, stubs());
    }
  };

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    setRelayChain(fake);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#4 a relayed Join whose wallet transaction the indexer shows at 7 s and its table transaction at 13 s gets a search every 3 s, then one read after the table transaction, then the alarm of the new turn deadline', async () => {
    const nextInTrace = traceOfRelayed(fake, [TABLE]);
    const { ok } = await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    await stepTo(7_000);
    nextInTrace();
    await stepTo(13_000);
    const atTableTransaction = { searches: countOf(fake, SEARCH_PATH), reads: countOf(fake, READ_PATH) };
    // The table transaction starts a turn.
    nextInTrace();
    setTableGetters(fake, TABLE_RAW, turnStarted);
    await stepTo(15_000);

    expect(ok).toBe(true);
    expect(atTableTransaction).toEqual({ searches: 4, reads: 0 });
    expect(countOf(fake, SEARCH_PATH)).toBe(5);
    expect(countOf(fake, READ_PATH)).toBe(1);
    expect(await alarmOf()).toBe(TURN_DEADLINE_ALARM_MS);
  });

  test('architecture#4 a relayed deposit waits for the table transaction 3 hops after the wallet transaction, then reads one time and sets the alarm of the new turn deadline', async () => {
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);
    const nextInTrace = traceOfRelayed(fake, [PLAYER_JETTON_WALLET, TABLE_JETTON_WALLET, TABLE]);
    await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, depsOf([TABLE]));
    // The indexer shows one more step of the trace each 3 s, from 4 s after the send.
    for (const at of [4_000, 7_000, 10_000]) {
      await stepTo(at);
      nextInTrace();
    }
    await stepTo(13_000);
    const readsBeforeTable = countOf(fake, READ_PATH);
    nextInTrace();
    setTableGetters(fake, TABLE_RAW, turnStarted);
    await stepTo(15_000);

    expect(readsBeforeTable).toBe(0);
    expect(countOf(fake, SEARCH_PATH)).toBe(5);
    expect(countOf(fake, READ_PATH)).toBe(1);
    expect(await alarmOf()).toBe(TURN_DEADLINE_ALARM_MS);
  });

  test('architecture#4 the search of a relayed message looks every 3 s until 7 s after the expiry time, with one last lookup at that time', async () => {
    const nextInTrace = traceOfRelayed(fake, [TABLE]);
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    // The wallet transaction lands, and the table transaction never comes.
    nextInTrace();
    await stepTo(EXPIRY_MS + SEARCH_GRACE_MS - STEP_MS);
    const beforeEnd = { searches: countOf(fake, SEARCH_PATH), reads: countOf(fake, READ_PATH) };
    await stepTo(EXPIRY_MS + SEARCH_GRACE_MS);

    // Searches at 3, 6, … 66 s, then the last search at 67 s.
    expect(beforeEnd).toEqual({ searches: 22, reads: 0 });
    expect(countOf(fake, SEARCH_PATH)).toBe(23);
    expect(countOf(fake, READ_PATH)).toBe(1);
    expect(await alarmOf()).toBeNull();
  });

  test('architecture#4 with a connected browser during a relayed search the table object reads one time each 2 s, and a search-only alarm and the read after the find add no read', async () => {
    const socket = await openTableSocket(TABLE);
    await socket.next();
    await socket.next();
    const readsAtConnect = countOf(fake, READ_PATH);
    const nextInTrace = traceOfRelayed(fake, [TABLE]);
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    nextInTrace();
    await stepTo(10_000);
    nextInTrace();
    await stepTo(12_000);

    // Reads at 2, 4, 6, 8, 10 and 12 s. The search at 12 s finds the table transaction at the same
    // alarm as the read for the browser, so that alarm reads one time.
    expect(readsAtConnect).toBe(1);
    expect(countOf(fake, READ_PATH) - readsAtConnect).toBe(6);
    expect(countOf(fake, SEARCH_PATH)).toBe(4);
  });

  test('architecture#4 demo#8 a relayed Deposit whose jetton wallet fails with 47 gives a refused transaction with the player wallet, 47 and the relay hash, and the search stops', async () => {
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);
    await loadTable();
    const readsAtLoad = countOf(fake, READ_PATH);
    const nextInTrace = traceOfRelayed(fake, [PLAYER_JETTON_WALLET], { exitCode: BALANCE_ERROR });
    await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, depsOf([TABLE]));
    nextInTrace();
    nextInTrace();
    await stepTo(3_000);
    const atFind = { searches: countOf(fake, SEARCH_PATH), reads: countOf(fake, READ_PATH) - readsAtLoad };
    await stepTo(12_000);
    const searchesLater = countOf(fake, SEARCH_PATH);
    const state = await firstState();

    expect(atFind).toEqual({ searches: 1, reads: 1 });
    expect(searchesLater).toBe(1);
    expect(state.refused).toEqual([{ sender: PLAYER.address.toRawString(), exitCode: BALANCE_ERROR, hash: RELAY_HASH }]);
  });

  test('architecture#4 a failed table transaction that the search finds and a later read folds gives one refused transaction', async () => {
    await loadTable();
    const nextInTrace = traceOfRelayed(fake, [TABLE], {
      exitCode: JOIN_BELOW_BLIND,
      inMessage: { source: PLAYER.address.toRawString(), body: join().body.toBoc().toString('base64') }
    });
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    nextInTrace();
    nextInTrace();
    await stepTo(3_000);
    const state = await firstState();

    expect(countOf(fake, SEARCH_PATH)).toBe(1);
    expect(state.refused).toEqual([{ sender: PLAYER.address.toRawString(), exitCode: JOIN_BELOW_BLIND, hash: RELAY_HASH }]);
  });

  test('architecture#4 demo#8 a message applied 1 s before its expiry time whose trace shows 5 s after the expiry time is found, and its events carry the relay hash', async () => {
    await loadTable();
    const seated = SeatAdded.toCell(SeatAdded.create({ seatKey: 1n, player: PLAYER.address })).toBoc().toString('base64');
    // The table transaction has the block time 1 s before the expiry time.
    const nextInTrace = traceOfRelayed(fake, [TABLE], {
      nowMs: FAKE_START_MS + EXPIRY_MS - 1_000,
      events: [seated],
      inMessage: { source: PLAYER.address.toRawString(), body: join().body.toBoc().toString('base64') }
    });
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    nextInTrace();
    await stepTo(EXPIRY_MS + LATE_TRACE_MS);
    nextInTrace();
    await stepTo(EXPIRY_MS + SEARCH_GRACE_MS);
    const state = await firstState();

    expect(state.events).toEqual([{ lt: '101', hash: RELAY_HASH, body: seated }]);
  });

  test('architecture#4 a refused transaction of the trace that the search stores before the first load of the table stays after that load', async () => {
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);
    const nextInTrace = traceOfRelayed(fake, [PLAYER_JETTON_WALLET], { exitCode: BALANCE_ERROR });
    await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, depsOf([TABLE]));
    nextInTrace();
    nextInTrace();
    await stepTo(3_000);
    const state = await firstState();

    expect(state.refused).toEqual([{ sender: PLAYER.address.toRawString(), exitCode: BALANCE_ERROR, hash: RELAY_HASH }]);
  });

  test('architecture#4 the refused list keeps the order in which the backend found its entries', async () => {
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);
    await loadTable();
    const nextInTrace = traceOfRelayed(fake, [PLAYER_JETTON_WALLET], { exitCode: BALANCE_ERROR });
    await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, depsOf([TABLE]));
    nextInTrace();
    nextInTrace();
    await stepTo(3_000);
    // A refused Join of the table that a later read finds. Its lt is lower than the lt of the jetton wallet.
    fake.transactions.push({
      account: TABLE_RAW,
      hash: 'table-50',
      lt: 50n,
      nowMs: 0,
      inMessageHash: 'join-50',
      inMessage: { source: PLAYER.address.toRawString(), body: join().body.toBoc().toString('base64') },
      exitCode: JOIN_BELOW_BLIND
    });
    const state = await firstState();

    expect(state.refused.map(({ exitCode, hash }) => ({ exitCode, hash }))).toEqual([
      { exitCode: BALANCE_ERROR, hash: RELAY_HASH },
      { exitCode: JOIN_BELOW_BLIND, hash: 'join-50' }
    ]);
  });
});

describe('the end of a search for a relayed message', () => {
  let fake: FakeTonApi;
  const WALLET = PLAYER.address.toRawString();
  const START = FAKE_START_MS;
  const EXPIRES_AT = START + EXPIRY_MS;

  // Adds one relayed message at the start time and runs the final search.
  const finalSearch = (): Promise<Awaited<ReturnType<RelayedSearch['run']>>> =>
    runInDurableObject(exports.TableObject.getByName(TABLE_RAW), async (_, state) => {
      const search = new RelayedSearch(state.storage, tonApiOf(env));
      await search.add({ hash: RELAY_HASH, expiresAt: EXPIRES_AT, wallet: WALLET, action: 'leave' }, START);

      return search.run(EXPIRES_AT + SEARCH_GRACE_MS, TABLE_RAW);
    });

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(START);
    setRelayChain(fake);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('architecture#11 a search that ends with no transaction gives the hash of the message in expired', async () => {
    const result = await finalSearch();

    expect(result.expired).toEqual([RELAY_HASH]);
  });

  test('architecture#11 a search that finds the table transaction gives no hash in expired', async () => {
    const nextInTrace = traceOfRelayed(fake, [TABLE]);
    nextInTrace();
    nextInTrace();
    const result = await finalSearch();

    expect(result.found).toHaveLength(1);
    expect(result.expired).toEqual([]);
  });
});
