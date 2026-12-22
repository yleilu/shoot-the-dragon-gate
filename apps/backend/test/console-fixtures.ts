import { Address, beginCell } from '@ton/core';
import { OpenTable, TableOpened } from '@stdg/contracts-ts/src/gen/GameLobby.gen';
import { env, exports } from 'cloudflare:workers';
import { maintainerWalletOf } from '../src/wallet-object';
import { advanceBy } from './fake-clock';
import { addressSlice, setJettonWallet, setLobbyTable, setNextTableIndex } from './fake-lobby';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { type ActivityOption, type ActivityState, addressOf, openSocket, reportObjectActivity } from './sockets';
import type { Cell } from '@ton/core';
import type { ConsoleMessage } from '@stdg/backend-api';
import type { FakeTonApi } from './fake-ton-api';
import type { ClientSocket } from './sockets';

// The shared values of the console object tests.

export const LOBBY = Address.parse(env.LOBBY_ADDRESS);
export const LOBBY_RAW = LOBBY.toRawString();
export const JETTON_MASTER = Address.parse(env.JETTON_MASTER_ADDRESS);
export const MAINTAINER = maintainerWalletOf(env.MAINTAINER_SECRET_KEY).wallet.address.toRawString();
/** The TON balance of the maintainer wallet: far more than 10 times the Timeout reserve. */
export const MAINTAINER_TON = 10_000_000_000n;
/** The 5 test player wallets of the console. */
export const WALLETS: readonly Address[] = [1, 2, 3, 4, 5].map((n) => addressOf(0x50 + n));
export const STRANGER = addressOf(0x5f);
/** The table address of each lobby index 0 to 4. */
export const TABLES: readonly Address[] = [0, 1, 2, 3, 4].map((index) => addressOf(0x70 + index));
export const LOBBY_PATH = '/api/v3/accountStates';
export const READ_INTERVAL_MS = 5_000;

export const consoleStub = () => exports.ConsoleObject.getByName('console');

/** The table at a lobby index. Throws for an index with no test table. */
export const tableAt = (index: number): Address => {
  const table = TABLES.at(index);
  if (table === undefined) {
    throw new Error(`No test table at index ${index}`);
  }

  return table;
};

const jettonWalletOf = (wallet: Address): Address => addressOf(wallet.hash[0] + 0x10);

/** The wallet message of a test player wallet, with the values that `setConsoleChain` gives it. */
export const walletMessageOf = (wallet: Address, n: number) => ({
  address: wallet.toRawString(),
  seqno: n,
  ton: String(1_000_000_000n + BigInt(n)),
  dgs: String(5_000_000_000n + BigInt(n))
});

/**
 * Gives a lobby table an account, the getters of an empty table and a table wallet.
 *
 * @param fake - The fake TON API.
 * @param table - The table address.
 */
export const setOpenTable = (fake: FakeTonApi, table: Address): void => {
  setTableGetters(fake, table.toRawString(), EMPTY_TABLE);
  fake.setGetMethod(table.toRawString(), 'get_table_wallet', [addressSlice(addressOf(table.hash[0] + 0x80))]);
};

/**
 * Sets the fake chain of the console tests: the maintainer wallet, the 5 test player wallets with
 * their jetton wallets, GameLobby with one transaction at lt 10, and the lobby tables.
 *
 * @param fake - The fake TON API.
 * @param options - `nextIndex`: the next table index of GameLobby. `open`: the indexes of the open tables.
 */
export const setConsoleChain = (fake: FakeTonApi, { nextIndex, open }: { readonly nextIndex: number; readonly open: readonly number[] }): void => {
  fake.accounts.set(MAINTAINER, { status: 'active', balance: MAINTAINER_TON, code: null, data: null });
  WALLETS.forEach((wallet, n) => {
    fake.accounts.set(wallet.toRawString(), { status: 'active', balance: 1_000_000_000n + BigInt(n + 1), code: null, data: null });
    fake.seqnos.set(wallet.toRawString(), n + 1);
    setJettonWallet(fake, JETTON_MASTER, wallet, jettonWalletOf(wallet));
    fake.jettonBalances.set(jettonWalletOf(wallet).toRawString(), 5_000_000_000n + BigInt(n + 1));
  });
  fake.accounts.set(LOBBY_RAW, { status: 'active', balance: 1_000_000_000n, code: null, data: null });
  fake.accounts.set(JETTON_MASTER.toRawString(), { status: 'active', balance: 1_000_000_000n, code: null, data: null });
  addLobbyTransaction(fake, 10n);
  setNextTableIndex(fake, LOBBY, nextIndex);
  TABLES.slice(0, nextIndex).forEach((table, index) => setLobbyTable(fake, LOBBY, table, index));
  open.forEach((index) => setOpenTable(fake, tableAt(index)));
};

/** One transaction of GameLobby. */
export interface LobbyTransaction {
  /** The block time of the transaction. By default the block time of the fake. */
  readonly nowMs?: number;
  readonly inMessageHash?: string;
  readonly inMessage?: { readonly from: Address; readonly body: Cell };
  readonly events?: readonly Cell[];
  readonly outMessages?: readonly { readonly to: Address; readonly body: Cell }[];
}

const boc = (cell: Cell): string => cell.toBoc().toString('base64');

/**
 * Adds a transaction of GameLobby.
 *
 * @param fake - The fake TON API.
 * @param lt - The lt of the transaction.
 * @param transaction - Its block time, its inbound message, its events and its internal out messages.
 */
export const addLobbyTransaction = (fake: FakeTonApi, lt: bigint, transaction: LobbyTransaction = {}): void => {
  const { inMessage } = transaction;
  fake.transactions.push({
    account: LOBBY_RAW,
    hash: `lobby-${lt}`,
    lt,
    nowMs: transaction.nowMs ?? fake.blockTimeMs,
    inMessageHash: transaction.inMessageHash ?? `lobby-in-${lt}`,
    ...(inMessage === undefined ? {} : { inMessage: { source: inMessage.from.toRawString(), body: boc(inMessage.body) } }),
    events: (transaction.events ?? []).map(boc),
    outMessages: (transaction.outMessages ?? []).map(({ to, body }) => ({ destination: to.toRawString(), body: boc(body) }))
  });
};

/** The event TableOpened of a table index. */
export const tableOpened = (queryId: bigint, opener: Address | null, index: number): Cell =>
  TableOpened.toCell(TableOpened.create({ queryId, opener, tableIndex: BigInt(index), table: tableAt(index) }));

/** The start of an OpenTable body: the opcode and the queryId. The console object reads only these. */
export const openTable = (queryId: bigint): Cell => beginCell().storeUint(OpenTable.PREFIX, 32).storeUint(queryId, 64).endCell();

/**
 * Sends an activity report on the console channel, and waits until the console object records it
 * (see `reportObjectActivity`).
 *
 * @param socket - The console channel.
 * @param state - The state to report.
 */
export const reportConsoleActivity = (socket: ClientSocket, state: ActivityState): Promise<void> =>
  reportObjectActivity(consoleStub(), socket, state);

/**
 * Opens the console channel, sends the hello of the wallets, and reads the hello of the backend and
 * the first console message.
 *
 * @param wallets - The test player wallets of the hello.
 * @param options - `activity` sets the state of the report that follows the hello (default `'active'`). `'none'` sends nothing.
 *   The helper waits until the console object records the report (see `reportConsoleActivity`).
 */
export const connectConsole = async (
  wallets: readonly Address[] = WALLETS,
  options: ActivityOption = {}
): Promise<{ readonly socket: ClientSocket; readonly hello: unknown; readonly first: ConsoleMessage }> => {
  const socket = await openSocket('/console');
  const hello = await socket.next();
  socket.send({ kind: 'wallets', addresses: wallets.map((wallet) => wallet.toString()) });
  const { activity = 'active' } = options;
  if (activity !== 'none') {
    await reportConsoleActivity(socket, activity);
  }
  const first = (await socket.next()) as ConsoleMessage;

  return { socket, hello, first };
};

/**
 * Moves the fake clock 5 s, runs the read of the console object at that time, and gives its console message.
 *
 * @param socket - The console channel.
 */
export const nextRead = async (socket: ClientSocket): Promise<ConsoleMessage> => {
  await advanceBy(READ_INTERVAL_MS, [consoleStub()]);

  return (await socket.next()) as ConsoleMessage;
};

/** The number of requests of the fake TON API to a path. */
export const countOf = (fake: FakeTonApi, path: string): number => fake.requests.filter((request) => request.path === path).length;
