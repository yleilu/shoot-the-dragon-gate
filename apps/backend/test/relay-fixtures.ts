import { Address, beginCell } from '@ton/core';
import { Join, Leave, Pass, Shoot } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { AskToTransfer, PayloadInline } from '@stdg/contracts-ts/src/gen/JettonWallet.gen';
import { runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { LobbyTableCache } from '../src/lobby-tables';
import { tonApiOf } from '../src/ton-api';
import { FAKE_START_MS } from './fake-clock';
import { setLobbyTable, setNextTableIndex } from './fake-lobby';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { setActiveWallet, v5r1WalletOf } from './player-wallet';
import { addressOf } from './sockets';
import type { Cell } from '@ton/core';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi, FakeTransaction } from './fake-ton-api';
import type { RelayDeps } from '../src/relay';

// The shared values of the relay tests.

export const LOBBY = Address.parse(env.LOBBY_ADDRESS);
export const JETTON_MASTER = Address.parse(env.JETTON_MASTER_ADDRESS);
export const TABLE = addressOf(0x7a);
export const TABLE_RAW = TABLE.toRawString();
export const TABLE_INDEX = 5;
export const STRANGER = addressOf(0x99);
export const PLAYER_JETTON_WALLET = addressOf(0x1e);
export const TABLE_JETTON_WALLET = addressOf(0x1f);
export const PLAYER = v5r1WalletOf(0x21);
export const SEARCH_PATH = '/api/v3/traces';
export const READ_PATH = '/api/v3/masterchainInfo';
const DEADLINE_S = FAKE_START_MS / 1000 + 60;

/** A Join to a table. */
export const join = (to: Address = TABLE): { readonly to: Address; readonly body: Cell } => ({ to, body: Join.toCell(Join.create()) });

/** A Pass to a table. */
export const pass = (to: Address = TABLE): { readonly to: Address; readonly body: Cell } => ({ to, body: Pass.toCell(Pass.create()) });

/** A Leave to a table. */
export const leave = (to: Address = TABLE): { readonly to: Address; readonly body: Cell } => ({ to, body: Leave.toCell(Leave.create()) });

/** A Shoot to a table. */
export const shoot = (to: Address = TABLE): { readonly to: Address; readonly body: Cell } => ({
  to,
  body: Shoot.toCell(Shoot.create({ bet: 1n, choice: null }))
});

/**
 * A deposit: an `AskToTransfer` to a jetton wallet.
 *
 * @param recipient - The `transferRecipient`.
 * @param options - `to`: the jetton wallet, by default the jetton wallet of the player. `sendExcessesTo`: by default the player wallet.
 */
export const deposit = (
  recipient: Address,
  { to = PLAYER_JETTON_WALLET, sendExcessesTo = PLAYER.address }: { readonly to?: Address; readonly sendExcessesTo?: Address } = {}
): { readonly to: Address; readonly body: Cell } => ({
  to,
  body: AskToTransfer.toCell(
    AskToTransfer.create({
      queryId: 1n,
      jettonAmount: 100n,
      transferRecipient: recipient,
      sendExcessesTo,
      customPayload: null,
      forwardTonAmount: 1n,
      forwardPayload: PayloadInline.create({ value: beginCell().endCell().beginParse() })
    })
  )
});

/** The table after a Join of the player: a turn of the player with a deadline 60 s after the fake clock start. */
export const turnStarted: FakeTableState = {
  ...EMPTY_TABLE,
  seats: [{ seatKey: 1, player: PLAYER.address, timeoutCount: 0 }],
  roundId: 1n,
  turn: { player: PLAYER.address, gate1: 2, gate2: 11, deadlineS: DEADLINE_S }
};

/** The alarm of the turn deadline of `turnStarted`, with the default alarm margin of 1.5 s. */
export const TURN_DEADLINE_ALARM_MS = DEADLINE_S * 1000 + 1_500;

/**
 * Sets the fake chain of the relay tests: an active player wallet, the lobby table `TABLE` of index 5,
 * and an empty table.
 */
export const setRelayChain = (fake: FakeTonApi): void => {
  setActiveWallet(fake, PLAYER.address, PLAYER.init);
  setLobbyTable(fake, LOBBY, TABLE, TABLE_INDEX);
  setNextTableIndex(fake, LOBBY, TABLE_INDEX + 1);
  setTableGetters(fake, TABLE_RAW, EMPTY_TABLE);
};

/**
 * The relay dependencies with new caches.
 *
 * @param known - Each table whose TableOpened the backend knows.
 */
export const depsOf = (known: readonly Address[] = []): RelayDeps => ({
  api: tonApiOf(env),
  lobby: LOBBY,
  jettonMaster: JETTON_MASTER,
  lobbyTables: new LobbyTableCache(LOBBY),
  v5r1Wallets: new Set(),
  jettonWallets: new Map(),
  knownOpenTables: { has: async (address) => known.some((table) => table.equals(Address.parse(address))) },
  tables: exports.TableObject
});

/** The number of requests to a path of the fake TON API. */
export const countOf = (fake: FakeTonApi, path: string): number => fake.requests.filter((request) => request.path === path).length;

/** The alarm of the table object of `TABLE`. */
export const alarmOf = (): Promise<number | null> =>
  runInDurableObject(exports.TableObject.getByName(TABLE_RAW), (_, state) => state.storage.getAlarm());

/**
 * The trace of the relayed message `fake-hash-1` as the fake indexer shows it, one step at a time:
 * the transaction of the player wallet first, then one transaction for each account of `hops`.
 *
 * @param fake - The fake TON API.
 * @param hops - The accounts after the player wallet, in the order of the trace.
 * @param lastHop - Values of the last transaction of the trace, for example the exit code of a failed transaction.
 * @param relayHash - The hash of the relayed message, by default the first hash of the fake.
 * @returns A function that adds the next transaction of the trace.
 */
export const traceOfRelayed = (
  fake: FakeTonApi,
  hops: readonly Address[],
  lastHop: Partial<FakeTransaction> = {},
  relayHash = 'fake-hash-1'
): (() => void) => {
  const accounts = [PLAYER.address, ...hops];
  let next = 0;

  return () => {
    const account = accounts.at(next);
    if (account === undefined) {
      throw new Error('The trace has no further transaction');
    }

    fake.transactions.push({
      account: account.toRawString(),
      hash: `trace-${next}`,
      lt: BigInt(100 + next),
      nowMs: 0,
      inMessageHash: next === 0 ? relayHash : `internal-${next}`,
      ...(next === 0 ? {} : { traceOf: relayHash }),
      ...(next === accounts.length - 1 ? lastHop : {})
    });
    next += 1;
  };
};
