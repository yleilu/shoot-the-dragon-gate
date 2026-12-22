// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { beginCell, contractAddress } from '@ton/core';
import { listDurableObjectIds, reset } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { actionOf, relayBoc } from '../src/relay';
import { TonApiError } from '../src/ton-api';
import { FAKE_START_MS, useFakeClock } from './fake-clock';
import { setJettonWallet, setLobbyTable, setNextTableIndex } from './fake-lobby';
import { useFakeTonApi } from './fake-ton-api';
import { sendAction, setActiveWallet, signedBocOf, v4WalletOf, v5r1RequestBocOf, v5r1WalletOf } from './player-wallet';
import {
  alarmOf,
  countOf,
  deposit,
  depsOf,
  JETTON_MASTER,
  join,
  leave,
  LOBBY,
  PLAYER,
  pass,
  PLAYER_JETTON_WALLET,
  setRelayChain,
  shoot,
  STRANGER,
  TABLE,
  TABLE_INDEX,
  TABLE_RAW
} from './relay-fixtures';
import { addressOf } from './sockets';
import type { FakeTonApi } from './fake-ton-api';

const SEARCH_INTERVAL_MS = 3_000;
const GET_METHOD_PATH = '/api/v3/runGetMethod';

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
    setRelayChain(fake);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('architecture#5 the relay gives the action pass, leave or join of a message to a table, and null for a Shoot and a deposit', () => {
    expect(actionOf(pass().body)).toBe('pass');
    expect(actionOf(leave().body)).toBe('leave');
    expect(actionOf(join().body)).toBe('join');
    expect(actionOf(shoot().body)).toBeNull();
    expect(actionOf(deposit(TABLE).body)).toBeNull();
    expect(actionOf(beginCell().endCell())).toBeNull();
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

  test('architecture#1 when toncenter answers a get method of an address with no account with 500, a Join to that address is refused, and a 500 for an account with code stays a failed request', async () => {
    fake.failGetMethodsWithoutAccount = true;
    const noAccount = await relayBoc({ boc: signedBocOf(PLAYER, [join(STRANGER)]) }, depsOf());
    fake.accounts.set(STRANGER.toRawString(), { status: 'active', balance: 1n, code: 'te6cckEBAQEAAgAAAEysuc0=', data: null });
    fake.failNextRequest(GET_METHOD_PATH);
    const withCode = await relayBoc({ boc: signedBocOf(PLAYER, [join(STRANGER)]) }, depsOf()).catch((error: unknown) => error);

    expect(noAccount).toEqual({ ok: false, error: expect.any(String) });
    expect(withCode).toBeInstanceOf(TonApiError);
    expect(fake.sentBocs).toEqual([]);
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

  test('architecture#1 a deposit whose sendExcessesTo is not the player wallet is refused', async () => {
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);

    const refused = await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE, { sendExcessesTo: STRANGER })]) }, depsOf());

    expect(refused).toEqual({ ok: false, error: expect.any(String) });
    expect(fake.sentBocs).toEqual([]);
  });

  test('architecture#1 a v5r1 request with extended actions, a setCode action or no action is refused, and the same request with one send action is sent', async () => {
    const refusals = await Promise.all(
      [
        v5r1RequestBocOf(PLAYER, { actions: [sendAction(join(LOBBY))], extendedTo: STRANGER }),
        v5r1RequestBocOf(PLAYER, { actions: [sendAction(join(LOBBY)), { type: 'setCode', newCode: beginCell().endCell() }] }),
        v5r1RequestBocOf(PLAYER, { actions: null }),
        v5r1RequestBocOf(PLAYER, { actions: [] })
      ].map((boc) => relayBoc({ boc }, depsOf()))
    );
    const sent = await relayBoc({ boc: v5r1RequestBocOf(PLAYER, { actions: [sendAction(join(LOBBY))] }) }, depsOf());

    expect(refusals).toEqual(Array.from({ length: 4 }, () => ({ ok: false, error: expect.any(String) })));
    expect(sent).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.sentBocs).toHaveLength(1);
  });

  test('architecture#1 a BOC with two internal messages whose second goes to a stranger is refused, and two to game contracts are sent', async () => {
    const refused = await relayBoc({ boc: signedBocOf(PLAYER, [join(LOBBY), join(STRANGER)]) }, depsOf());
    const sent = await relayBoc({ boc: signedBocOf(PLAYER, [join(LOBBY), join()]) }, depsOf());

    expect(refused).toEqual({ ok: false, error: expect.any(String) });
    expect(sent).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.sentBocs).toHaveLength(1);
  });

  test('architecture#1 an AskToTransfer straight to a known or cached table reads no jetton wallet address, and a deposit reads it one time', async () => {
    // The known table wakes its table object. The fake clock keeps its alarm far from the real time.
    useFakeClock(FAKE_START_MS);
    setJettonWallet(fake, JETTON_MASTER, PLAYER.address, PLAYER_JETTON_WALLET);
    const toKnown = await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE, { to: TABLE })]) }, depsOf([TABLE]));
    const deps = depsOf();
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, deps);
    const toCached = await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE, { to: TABLE })]) }, deps);
    const masterReadsBefore = fake.requests.filter(({ address }) => address === JETTON_MASTER.toRawString()).length;
    await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, deps);
    await relayBoc({ boc: signedBocOf(PLAYER, [deposit(TABLE)]) }, deps);

    expect([toKnown.ok, toCached.ok]).toEqual([true, true]);
    expect(masterReadsBefore).toBe(0);
    expect(fake.requests.filter(({ address }) => address === JETTON_MASTER.toRawString())).toHaveLength(1);
  });

  test('architecture#4 a relayed Join to a table that passes the relay check and whose TableOpened the backend does not know is sent, and no table object exists', async () => {
    // A table that no other test wakes: the list of object ids is not empty after a test that wakes TABLE.
    const unknownTable = addressOf(0x7c);
    setLobbyTable(fake, LOBBY, unknownTable, TABLE_INDEX + 1);
    setNextTableIndex(fake, LOBBY, TABLE_INDEX + 2);
    const boc = signedBocOf(PLAYER, [join(unknownTable)]);

    expect(await relayBoc({ boc }, depsOf())).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.sentBocs).toEqual([boc]);
    expect((await listDurableObjectIds(env.TABLES)).map((id) => id.toString())).not.toContain(
      env.TABLES.idFromName(unknownTable.toRawString()).toString()
    );
  });

  test('architecture#4 a relayed message to a table whose TableOpened the backend knows wakes its table object, and the relay check makes no TON request for that table', async () => {
    useFakeClock(FAKE_START_MS);

    expect(await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]))).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(fake.requests.filter(({ address }) => address === TABLE_RAW)).toEqual([]);
    expect(countOf(fake, GET_METHOD_PATH)).toBe(0);
    expect((await listDurableObjectIds(env.TABLES)).map((id) => id.toString())).toEqual([env.TABLES.idFromName(TABLE_RAW).toString()]);
    expect(await alarmOf()).toBe(FAKE_START_MS + SEARCH_INTERVAL_MS);
  });
});
