// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Address, beginCell, contractAddress } from '@ton/core';
import { Join } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { AskToTransfer, PayloadInline } from '@stdg/contracts-ts/src/gen/JettonWallet.gen';
import { listDurableObjectIds, reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { LobbyTableCache } from '../src/lobby-tables';
import { relayBoc } from '../src/relay';
import { tonApiOf } from '../src/ton-api';
import { advanceBy, FAKE_START_MS, useFakeClock } from './fake-clock';
import { setJettonWallet, setLobbyTable, setNextTableIndex } from './fake-lobby';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { setActiveWallet, signedBocOf, v4WalletOf, v5r1WalletOf } from './player-wallet';
import { addressOf } from './sockets';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';
import type { RelayDeps } from '../src/relay';

const LOBBY = Address.parse(env.LOBBY_ADDRESS);
const JETTON_MASTER = Address.parse(env.JETTON_MASTER_ADDRESS);
const TABLE = addressOf(0x7a);
const TABLE_RAW = TABLE.toRawString();
const TABLE_INDEX = 5;
const STRANGER = addressOf(0x99);
const PLAYER_JETTON_WALLET = addressOf(0x1e);
const PLAYER = v5r1WalletOf(0x21);
const SEARCH_INTERVAL_MS = 3_000;
const EXPIRY_MS = 60_000;
const DEFAULT_ALARM_MARGIN_MS = 1_500;
const DEADLINE_S = FAKE_START_MS / 1000 + 60;
const SEARCH_PATH = '/api/v3/transactionsByMessage';
const READ_PATH = '/api/v3/masterchainInfo';

const join = (to: Address = TABLE) => ({ to, body: Join.toCell(Join.create()) });

const deposit = (recipient: Address) => ({
  to: PLAYER_JETTON_WALLET,
  body: AskToTransfer.toCell(
    AskToTransfer.create({
      queryId: 1n,
      jettonAmount: 100n,
      transferRecipient: recipient,
      sendExcessesTo: PLAYER.address,
      customPayload: null,
      forwardTonAmount: 1n,
      forwardPayload: PayloadInline.create({ value: beginCell().endCell().beginParse() })
    })
  )
});

const turnStarted: FakeTableState = {
  ...EMPTY_TABLE,
  seats: [{ seatKey: 1, player: PLAYER.address, timeoutCount: 0 }],
  roundId: 1n,
  turn: { player: PLAYER.address, gate1: 2, gate2: 11, deadlineS: DEADLINE_S }
};

// The relay dependencies with new caches. `known` holds each table whose TableOpened the backend knows.
const depsOf = (known: readonly Address[] = []): RelayDeps => ({
  api: tonApiOf(env),
  lobby: LOBBY,
  jettonMaster: JETTON_MASTER,
  lobbyTables: new LobbyTableCache(LOBBY),
  v5r1Wallets: new Set(),
  jettonWallets: new Map(),
  knownOpenTables: { has: async (address) => known.some((table) => table.equals(Address.parse(address))) },
  tables: exports.TableObject
});

const countOf = (fake: FakeTonApi, path: string): number => fake.requests.filter((request) => request.path === path).length;

const alarmOf = (): Promise<number | null> =>
  runInDurableObject(exports.TableObject.getByName(TABLE_RAW), (_, state) => state.storage.getAlarm());

const postRelay = async (boc: string): Promise<{ status: number; body: unknown }> => {
  const response = await exports.default.fetch('https://backend.test/relay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boc })
  });

  return { status: response.status, body: await response.json() };
};

describe('player message relay', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    setActiveWallet(fake, PLAYER.address, PLAYER.init);
    setLobbyTable(fake, LOBBY, TABLE, TABLE_INDEX);
    setNextTableIndex(fake, LOBBY, TABLE_INDEX + 1);
    setTableGetters(fake, TABLE_RAW, EMPTY_TABLE);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('architecture#1 a BOC to an address that is not a contract of this game is not sent and gets an error, and a BOC from a wallet with a different code gets the same result', async () => {
    const other = v4WalletOf(0x22);
    setActiveWallet(fake, other.address, other.init);

    const stranger = await relayBoc({ boc: signedBocOf(PLAYER, [join(STRANGER)]) }, depsOf());
    const otherCode = await relayBoc({ boc: signedBocOf(other, [join(LOBBY)]) }, depsOf());
    const lobby = await relayBoc({ boc: signedBocOf(PLAYER, [join(LOBBY)]) }, depsOf());

    expect(stranger).toEqual({ ok: false, error: expect.any(String) });
    expect(otherCode).toEqual({ ok: false, error: expect.any(String) });
    expect(lobby).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.sentBocs).toHaveLength(1);
  });

  test('architecture#1 a valid BOC of a test player wallet reaches the fake TON HTTP API byte for byte', async () => {
    const boc = signedBocOf(PLAYER, [join(LOBBY)]);

    expect(await postRelay(boc)).toEqual({ status: 200, body: { ok: true, hash: 'fake-hash-1' } });
    expect(fake.sentBocs).toEqual([boc]);
  });

  test('architecture#1 the relay refuses a request with no BOC and a BOC that does not parse, and sends nothing', async () => {
    const noBoc = await exports.default.fetch('https://backend.test/relay', { method: 'POST', body: '{}' });
    const badBoc = await postRelay('not a boc');

    expect({ status: noBoc.status, body: await noBoc.json() }).toEqual({ status: 400, body: { ok: false, error: expect.any(String) } });
    expect(badBoc).toEqual({ status: 400, body: { ok: false, error: expect.any(String) } });
    expect(fake.sentBocs).toEqual([]);
  });

  test('architecture#1 the second BOC of an active test player wallet needs no account read', async () => {
    const deps = depsOf();
    await relayBoc({ boc: signedBocOf(PLAYER, [join(LOBBY)]) }, deps);
    const accountReads = countOf(fake, '/api/v3/accountStates');

    expect(await relayBoc({ boc: signedBocOf(PLAYER, [join(LOBBY)]) }, deps)).toEqual({ ok: true, hash: 'fake-hash-2' });
    expect(accountReads).toBe(1);
    expect(countOf(fake, '/api/v3/accountStates')).toBe(1);
  });

  test('architecture#1 the first BOC of a test player wallet that is not deployed yet carries a v5r1 state init, and the relay sends it', async () => {
    const fresh = v5r1WalletOf(0x23);
    const boc = signedBocOf(fresh, [join(LOBBY)], { init: fresh.init });

    expect(await relayBoc({ boc }, depsOf())).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(await relayBoc({ boc: signedBocOf(fresh, [join(LOBBY)]) }, depsOf())).toEqual({ ok: false, error: expect.any(String) });
    expect(fake.sentBocs).toEqual([boc]);
  });

  test('architecture#1 a BOC with a v5r1 state init to an address that is not the address of that state init is refused', async () => {
    const fresh = v5r1WalletOf(0x24);
    const elsewhere = addressOf(0x55);

    const refused = await relayBoc({ boc: signedBocOf(fresh, [join(LOBBY)], { to: elsewhere, init: fresh.init }) }, depsOf());

    expect(contractAddress(0, fresh.init).equals(elsewhere)).toBe(false);
    expect(refused).toEqual({ ok: false, error: expect.any(String) });
    expect(fake.sentBocs).toEqual([]);
  });

  test('architecture#1 a BOC with a v5r1 state init to an active account with a different code is refused', async () => {
    const fresh = v5r1WalletOf(0x25);
    setActiveWallet(fake, fresh.address, v4WalletOf(0x25).init);

    const refused = await relayBoc({ boc: signedBocOf(fresh, [join(LOBBY)], { init: fresh.init }) }, depsOf());

    expect(refused).toEqual({ ok: false, error: expect.any(String) });
    expect(fake.sentBocs).toEqual([]);
  });

  test('architecture#1 a Join to get_table_address(5) is refused while get_next_table_index is 5 and sent when it is 6', async () => {
    const deps = depsOf();
    setNextTableIndex(fake, LOBBY, TABLE_INDEX);
    const refused = await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, deps);
    setNextTableIndex(fake, LOBBY, TABLE_INDEX + 1);
    const sent = await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, deps);

    expect(refused).toEqual({ ok: false, error: expect.any(String) });
    expect(sent).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(deps.lobbyTables.has(TABLE_RAW)).toBe(true);
  });

  test('architecture#1 a Join to a table whose get_table_address of its index is a different address is refused', async () => {
    setLobbyTable(fake, LOBBY, addressOf(0x7b), TABLE_INDEX);

    expect(await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf())).toEqual({ ok: false, error: expect.any(String) });
    expect(fake.sentBocs).toEqual([]);
  });

  test('architecture#1 a deposit AskToTransfer to a lobby table from the jetton wallet of that player is sent', async () => {
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);

    const sent = await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, depsOf());
    const toStranger = await relayBoc({ boc: signedBocOf(PLAYER, [deposit(STRANGER)]) }, depsOf());

    expect(sent).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(toStranger).toEqual({ ok: false, error: expect.any(String) });
    expect(fake.sentBocs).toHaveLength(1);
  });

  test('architecture#4 a relayed Join to a table that passes the relay check and whose TableOpened the backend does not know is sent, and no table object exists', async () => {
    const boc = signedBocOf(PLAYER, [join()]);

    expect(await relayBoc({ boc }, depsOf())).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.sentBocs).toEqual([boc]);
    expect(await listDurableObjectIds(env.TABLES)).toEqual([]);
  });

  test('architecture#4 a relayed message to a table whose TableOpened the backend knows wakes its table object, and the relay check makes no TON request for that table', async () => {
    useFakeClock(FAKE_START_MS);

    expect(await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]))).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.requests.filter(({ address }) => address === TABLE_RAW)).toEqual([]);
    expect(countOf(fake, '/api/v3/runGetMethod')).toBe(0);
    expect((await listDurableObjectIds(env.TABLES)).map((id) => id.toString())).toEqual([env.TABLES.idFromName(TABLE_RAW).toString()]);
    expect(await alarmOf()).toBe(FAKE_START_MS + SEARCH_INTERVAL_MS);
  });

  test('architecture#4 a relayed message that the fake API applies 7 s later gets a search every 3 s, then one read, then the alarm of the new turn deadline', async () => {
    useFakeClock(FAKE_START_MS);
    const stubs = [exports.TableObject.getByName(TABLE_RAW)];
    const { ok } = await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    await advanceBy(SEARCH_INTERVAL_MS, stubs);
    await advanceBy(SEARCH_INTERVAL_MS, stubs);
    const searchesBefore = countOf(fake, SEARCH_PATH);
    await advanceBy(1_000, stubs);
    // The message lands in the wallet of the player 7 s after the send, and the table starts a turn.
    setTableGetters(fake, TABLE_RAW, turnStarted);
    fake.transactions.push({ account: PLAYER.address.toRawString(), hash: 'wallet-1', lt: 5n, nowMs: 0, inMessageHash: 'fake-hash-1' });
    await advanceBy(1_000, stubs);
    const readsBeforeFind = countOf(fake, READ_PATH);
    await advanceBy(1_000, stubs);

    expect(ok).toBe(true);
    expect(searchesBefore).toBe(2);
    expect(readsBeforeFind).toBe(0);
    expect(countOf(fake, SEARCH_PATH)).toBe(3);
    expect(countOf(fake, READ_PATH)).toBe(1);
    expect(await alarmOf()).toBe(DEADLINE_S * 1000 + DEFAULT_ALARM_MARGIN_MS);
  });

  test('architecture#4 a relayed message that never lands stops its search at the expiry time, then one read, and with nothing pending no alarm', async () => {
    useFakeClock(FAKE_START_MS);
    const stubs = [exports.TableObject.getByName(TABLE_RAW)];
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    for (let step = 0; step < EXPIRY_MS / SEARCH_INTERVAL_MS - 1; step += 1) {
      await advanceBy(SEARCH_INTERVAL_MS, stubs);
    }
    const readsBeforeExpiry = countOf(fake, READ_PATH);
    await advanceBy(SEARCH_INTERVAL_MS, stubs);

    expect(readsBeforeExpiry).toBe(0);
    expect(countOf(fake, SEARCH_PATH)).toBe(EXPIRY_MS / SEARCH_INTERVAL_MS - 1);
    expect(countOf(fake, READ_PATH)).toBe(1);
    expect(await alarmOf()).toBeNull();
  });
});
