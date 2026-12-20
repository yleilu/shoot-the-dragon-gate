import type { Address, Message, Transaction } from '@ton/core';
import { errorName, gameLobby, minTon, TestGameTable } from '@stdg/contracts-ts';
import type { ActionResult, ChainConnection, OpenLogEntry, TableParamsInput } from '../types';
import { isTo } from './start';
import type { SimulatedWorld } from './start';
import { readLobbyTables } from './table-list';
import type { TableRegistry } from './tables';
import { walletTonRefusal } from './wallet-ton';

export interface LobbyContext {
  readonly world: SimulatedWorld;
  readonly tables: TableRegistry;
}

/** The open of a table through GameLobby and the open log. */
export interface Lobby {
  /** Sends one open. The caller runs it on the serial runner and publishes after it. */
  readonly openTable: ChainConnection['openTable'];
  /** Each open, newest first. */
  readonly openLog: () => readonly OpenLogEntry[];
}

type OpenResult = OpenLogEntry['result'];

const OP_BITS = 32;

const hasPrefix = (message: Message, prefix: number): boolean => {
  const body = message.body.beginParse();

  return body.remainingBits >= OP_BITS && body.preloadUint(OP_BITS) === prefix;
};

/** The bodies of the internal messages to `opener` in the message chain that have the opcode `prefix`. */
const repliesTo = (transactions: readonly Transaction[], opener: Address, prefix: number): Message[] =>
  transactions.flatMap(({ inMessage }) =>
    inMessage === undefined || inMessage === null || !isTo(inMessage, opener) || !hasPrefix(inMessage, prefix)
      ? []
      : [inMessage],
  );

/** The events `TableOpened` of the lobby in the message chain: its external out messages. */
const tableOpenedEvents = (transactions: readonly Transaction[], lobby: Address): gameLobby.TableOpened[] =>
  transactions.flatMap(({ outMessages }) =>
    outMessages
      .values()
      .filter(({ info }) => info.type === 'external-out' && info.src.equals(lobby))
      .filter((message) => hasPrefix(message, gameLobby.TableOpened.PREFIX))
      .map(({ body }) => gameLobby.TableOpened.fromSlice(body.beginParse())),
  );

interface OpenQuery {
  readonly lobby: Address;
  readonly opener: Address;
  readonly queryId: bigint;
}

/**
 * The result of one open, from the messages and the events of its send (`demo.md` *Chain
 * connection*): a `TableOpenRefused` or a `TableDeployBounced` to the opener, or the event
 * `TableOpened` of the lobby, each with the `queryId` of the open. A bounce gives the exit code of the
 * failed transaction of the table. Gives `null` when the send holds none of the three.
 *
 * @param transactions - The transactions of the send.
 * @param failure - The `ActionResult` of the send: the first failed transaction, when one failed.
 * @param query - The lobby, the opener and the `queryId` of the open.
 */
export const openResultOf = (
  transactions: readonly Transaction[],
  failure: ActionResult,
  query: OpenQuery,
): OpenResult | null => {
  const { lobby, opener, queryId } = query;
  const refusal = repliesTo(transactions, opener, gameLobby.TableOpenRefused.PREFIX)
    .map(({ body }) => gameLobby.TableOpenRefused.fromSlice(body.beginParse()))
    .find((message) => message.queryId === queryId);
  if (refusal !== undefined) {
    const exitCode = Number(refusal.exitCode);

    return { ok: false, exitCode, name: errorName(exitCode) };
  }
  const bounced = repliesTo(transactions, opener, gameLobby.TableDeployBounced.PREFIX).some(
    ({ body }) => gameLobby.TableDeployBounced.fromSlice(body.beginParse()).queryId === queryId,
  );
  if (bounced && !failure.ok) {
    return failure;
  }
  const opened = tableOpenedEvents(transactions, lobby).find((event) => event.queryId === queryId);

  return opened === undefined ? null : { ok: true, table: opened.table.toRawString() };
};

const toParams = (params: TableParamsInput): gameLobby.TableParams =>
  gameLobby.TableParams.create({
    blind: params.blind,
    turnTime: BigInt(params.turnTime),
    deckCount: BigInt(params.deckCount),
    minPlayers: BigInt(params.minPlayers),
    maxSeats: BigInt(params.maxSeats),
  });

/**
 * Creates the open of a table (`demo.md` *Open a table form*, `contracts/lobby.md` *Open a table*).
 * An open sends `OpenTable` from the opener with the open minimum at the fee prices of the chain.
 * The query ids count from 1. When the wallet of the opener cannot pay for the open, the open gives
 * `C5 WalletTonLow` and sends nothing. After each send, the lobby table list is read again, and each
 * new lobby table goes to the table registry after the test table, in table index order.
 *
 * @param context - The world and the table registry.
 */
export const createLobby = (context: LobbyContext): Lobby => {
  const { world, tables } = context;
  const { blockchain, lobby } = world;
  const log: OpenLogEntry[] = [];
  let lastQueryId = 0n;

  const walletOf = (player: string): SimulatedWorld['players'][number]['wallet'] => {
    const found = world.players.find(({ name }) => name === player);
    if (found === undefined) {
      throw new Error(`Unknown player ${player}`);
    }

    return found.wallet;
  };

  // The table list of contracts/lobby.md, Table list. A table that the registry does not hold yet goes to it.
  const addNewTables = async (): Promise<void> => {
    const listed = await readLobbyTables(world);
    await listed.reduce(async (previous, { index, address }) => {
      await previous;
      if (!tables.has(address.toRawString())) {
        // GameTable has each getter and each player message of TestGameTable. It refuses SetNextCards.
        await tables.add(blockchain.openContract(TestGameTable.fromAddress(address)), {
          label: `Table #${index}`,
          isTestTable: false,
        });
      }
    }, Promise.resolve());
  };

  const open = async (opener: string, params: TableParamsInput, queryId: bigint, openTon: bigint): Promise<OpenResult> => {
    const wallet = walletOf(opener);
    const { result, outcome } = await tables.sendLogged({
      from: opener,
      to: lobby.address,
      op: 'OpenTable',
      send: () =>
        lobby.sendOpenTable(wallet.getSender(), openTon, { queryId, params: toParams(params) }),
    });
    await addNewTables();
    const found = openResultOf(result.transactions, outcome, { lobby: lobby.address, opener: wallet.address, queryId });
    if (found !== null) {
      return found;
    }
    if (!outcome.ok) {
      return outcome;
    }
    throw new Error(`The open with the query id ${queryId} got no TableOpenRefused, no TableDeployBounced and no TableOpened`);
  };

  return {
    openTable: async (opener, params) => {
      // The wallet check of demo.md *Console refusals*, kind 2: a refused open sends nothing and gets no query id.
      const openTon = minTon('OpenTable', world.feePrices());
      const tonLow = await walletTonRefusal(world, walletOf(opener).address, openTon);
      if (tonLow !== null) {
        return tonLow;
      }
      lastQueryId += 1n;
      const queryId = lastQueryId;
      const entry: OpenLogEntry = { queryId, opener, params, result: await open(opener, params, queryId, openTon) };
      log.unshift(entry);

      return entry;
    },
    openLog: () => [...log],
  };
};
