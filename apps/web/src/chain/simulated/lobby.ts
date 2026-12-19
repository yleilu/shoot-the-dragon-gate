import type { Address, Transaction } from '@ton/core';
import { errorName, gameLobby, MIN_TON_OPEN_TABLE, TestGameTable } from '@stdg/contracts-ts';
import type { ChainConnection, OpenLogEntry, TableParamsInput } from '../types';
import { isTo } from './start';
import type { SimulatedWorld } from './start';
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

/** The exit code of a `TableOpenRefused` message to the opener in the message chain, or `null`. */
const refusalOf = (transactions: readonly Transaction[], opener: Address): number | null =>
  transactions.reduce<number | null>((found, { inMessage }) => {
    if (found !== null || inMessage === undefined || inMessage === null || !isTo(inMessage, opener)) {
      return found;
    }
    const body = inMessage.body.beginParse();
    if (body.remainingBits < OP_BITS || body.preloadUint(OP_BITS) !== gameLobby.TableOpenRefused.PREFIX) {
      return found;
    }

    return Number(gameLobby.TableOpenRefused.fromSlice(body).exitCode);
  }, null);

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
 * An open sends `OpenTable` from the opener with `MIN_TON_OPEN_TABLE`. The query ids count from 1.
 * When the wallet of the opener cannot pay for the open, the open gives `C5 WalletTonLow` and sends nothing.
 * A lobby table goes to the table registry after the test table, in table index order.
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

  const open = async (opener: string, params: TableParamsInput, queryId: bigint): Promise<OpenResult> => {
    const wallet = walletOf(opener);
    const tableParams = toParams(params);
    const tableIndex = await lobby.getNextTableIndex();
    const { result, outcome } = await tables.sendLogged({
      from: opener,
      to: lobby.address,
      op: 'OpenTable',
      send: () => lobby.sendOpenTable(wallet.getSender(), MIN_TON_OPEN_TABLE, { queryId, params: tableParams }),
    });
    const refusal = refusalOf(result.transactions, wallet.address);
    if (refusal !== null) {
      return { ok: false, exitCode: refusal, name: errorName(refusal) };
    }
    if (!outcome.ok) {
      return outcome;
    }
    const address = await lobby.getTableAddress(tableParams, tableIndex);
    const { accountState } = await blockchain.getContract(address);
    if (accountState === undefined || accountState.type !== 'active') {
      throw new Error(`The open of table #${tableIndex} deployed no table at ${address.toRawString()}`);
    }
    // GameTable has each getter and each player message of TestGameTable. It refuses SetNextCards.
    await tables.add(blockchain.openContract(TestGameTable.fromAddress(address)), {
      label: `Table #${tableIndex}`,
      isTestTable: false,
    });

    return { ok: true, table: address.toRawString() };
  };

  return {
    openTable: async (opener, params) => {
      // The wallet check of demo.md *Console refusals*, kind 2: a refused open sends nothing and gets no query id.
      const tonLow = await walletTonRefusal(world, walletOf(opener).address, MIN_TON_OPEN_TABLE);
      if (tonLow !== null) {
        return tonLow;
      }
      lastQueryId += 1n;
      const queryId = lastQueryId;
      const entry: OpenLogEntry = { queryId, opener, params, result: await open(opener, params, queryId) };
      log.unshift(entry);

      return entry;
    },
    openLog: () => [...log],
  };
};
