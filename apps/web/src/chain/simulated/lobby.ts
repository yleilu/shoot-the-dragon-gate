import type { Address, Message, Transaction } from '@ton/core';
import { errorName, gameLobby, minTon, TestGameTable } from '@stdg/contracts-ts';
import type { ActionResult, ConsoleRefusal, OpenLogEntry, OpenTableResult, PendingOpen, TableParamsInput } from '../types';
import { tableParamsOf } from '../open-params';
import { OPEN_BOUNCE_WINDOW_S } from './open-window';
import { isTo } from './start';
import type { SimulatedWorld } from './start';
import { readLobbyTables } from './table-list';
import type { LoggedResult, TableRegistry } from './tables';
import { walletTonRefusal } from './wallet-ton';

export interface LobbyContext {
  readonly world: SimulatedWorld;
  readonly tables: TableRegistry;
}

/**
 * A sent open. `settled` gives its log entry when its result is known: at the finality block of its
 * trace, or at its expiry time with `C8 OpenNoReply`. It also gives the console refusal of an open
 * that was not sent. `traced` resolves at the finality block of the trace. The object holds the
 * promises, so that the serial job of the send waits for no block and no expiry time.
 */
export interface SentOpen {
  readonly settled: Promise<OpenLogEntry | ConsoleRefusal>;
  readonly traced: Promise<unknown>;
}

/** The open of a table through GameLobby and the open log. */
export interface Lobby {
  /** Puts one open on the list of the next block. The caller runs it on the serial runner. */
  readonly openTable: (opener: string, params: TableParamsInput) => Promise<SentOpen>;
  /**
   * Adds each new lobby table to the table registry. It reads the lobby table list while an open
   * waits for its result, and one time after that result. The caller runs it in each serial job
   * that reads the chain.
   */
  readonly addNewTables: () => Promise<void>;
  /** Each open with a result, newest first. */
  readonly openLog: () => readonly OpenLogEntry[];
  /** The last open while it waits for its result, or `null`. */
  readonly pendingOpen: () => PendingOpen | null;
  /**
   * Gives `C8 OpenNoReply` to each waiting open whose expiry time is before the chain time. The
   * caller runs it in each serial job, after the job moved the chain time or sent its message.
   */
  readonly expireOpens: () => void;
  /**
   * The test handle of misuse case 42 (`demo.md` *Terms*, *Test handle*): the next open delivers the
   * transactions up to and with the deploy transaction of the table, and drops each later message.
   */
  readonly stopOpenReplies: () => void;
}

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
): OpenTableResult | null => {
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

type SimulatedWallet = SimulatedWorld['players'][number]['wallet'];

/** The result of the send of an open, or the block time of its lobby transaction when the send holds no result. */
type SendResult = { readonly result: OpenTableResult } | { readonly openedAt: number };

/** An open that waits for its result until its expiry time. */
interface Waiting {
  readonly sent: Omit<OpenLogEntry, 'result'>;
  readonly openedAt: number;
  readonly expiresAt: number;
  readonly resolve: (entry: OpenLogEntry) => void;
}

/** True when the transaction is the deploy of a table: its message comes from the lobby and holds a state init. */
const isDeployFrom = ({ inMessage }: Transaction, lobby: Address): boolean =>
  inMessage !== undefined &&
  inMessage !== null &&
  inMessage.info.type === 'internal' &&
  inMessage.info.src.equals(lobby) &&
  inMessage.init !== undefined &&
  inMessage.init !== null;

/** The block time of the lobby transaction of an open: the first transaction whose message goes to the lobby. */
const lobbyTimeOf = (transactions: readonly Transaction[], lobby: Address): number => {
  const found = transactions.find(({ inMessage }) => inMessage !== undefined && inMessage !== null && isTo(inMessage, lobby));
  if (found === undefined) {
    throw new Error('The open has no lobby transaction');
  }

  return found.now;
};

/**
 * Creates the open of a table (`demo.md` *Open a table form*, `contracts/lobby.md` *Open a table*).
 * An open sends `OpenTable` from the opener with the open minimum at the fee prices of the chain.
 * The query ids count from 1. When the wallet of the opener cannot pay for the open, the open gives
 * `C5 WalletTonLow` and sends nothing. During the trace of an open, the lobby table list is read in
 * each check, and each new lobby table goes to the table registry after the test table, in table
 * index order. An open whose trace holds no result waits until its expiry time, then gets
 * `C8 OpenNoReply`.
 *
 * @param context - The world and the table registry.
 */
export const createLobby = (context: LobbyContext): Lobby => {
  const { world, tables } = context;
  const { blockchain, lobby } = world;
  const log: OpenLogEntry[] = [];
  let waiting: Waiting[] = [];
  let lastQueryId = 0n;
  let repliesStopped = false;
  // The opens whose trace has no result yet, and a read of the table list that is still due after a result.
  let opening = 0;
  let readDue = false;

  const walletOf = (player: string): SimulatedWallet => {
    const found = world.players.find(({ name }) => name === player);
    if (found === undefined) {
      throw new Error(`Unknown player ${player}`);
    }

    return found.wallet;
  };

  // The table list of contracts/lobby.md, Table list. A table that the registry does not hold yet goes to it.
  const addNewTables = async (): Promise<void> => {
    if (opening === 0 && !readDue) {
      return;
    }
    readDue = false;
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

  const record = (sent: Waiting['sent'], result: OpenTableResult): OpenLogEntry => {
    const entry: OpenLogEntry = { ...sent, result };
    log.unshift(entry);

    return entry;
  };

  // The result of an open from the transactions of its trace.
  const sendResultOf = ({ result, outcome }: LoggedResult, opener: Address, queryId: bigint): SendResult => {
    const found = openResultOf(result.transactions, outcome, { lobby: lobby.address, opener, queryId });
    if (found !== null) {
      return { result: found };
    }
    if (!outcome.ok) {
      return { result: outcome };
    }

    return { openedAt: lobbyTimeOf(result.transactions, lobby.address) };
  };

  /**
   * Puts the open on the list of the next block. When its trace ends, in its last block, the open log
   * gets its entry, or the open waits for its expiry time. `traced` resolves at the finality block.
   */
  const open = async (sent: Waiting['sent'], openTon: bigint): Promise<SentOpen> => {
    const { opener, params, queryId } = sent;
    const wallet = walletOf(opener);
    const openTable = { queryId, params: tableParamsOf(params) };
    const stopped = repliesStopped;
    repliesStopped = false;
    // The stop of misuse case 42: the trace ends after the deploy transaction of the table.
    const stopAfter = stopped ? (transaction: Transaction) => isDeployFrom(transaction, lobby.address) : undefined;
    let ended = false;
    const end = (): void => {
      if (!ended) {
        ended = true;
        opening -= 1;
        readDue = true;
      }
    };
    let resolveEntry: (entry: OpenLogEntry) => void = () => undefined;
    const entry = new Promise<OpenLogEntry>((resolve) => {
      resolveEntry = resolve;
    });
    opening += 1;
    const { settled } = await tables.enqueueLogged({
      from: opener,
      to: lobby.address,
      op: 'OpenTable',
      send: () => lobby.sendOpenTable(wallet.getSender(), openTon, openTable),
      ...(stopAfter === undefined ? {} : { stopAfter }),
      onEnded: (logged) => {
        end();
        const sendResult = sendResultOf(logged, wallet.address, queryId);
        if ('result' in sendResult) {
          resolveEntry(record(sent, sendResult.result));
        } else {
          const { openedAt } = sendResult;
          waiting.push({ sent, openedAt, expiresAt: openedAt + OPEN_BOUNCE_WINDOW_S, resolve: resolveEntry });
        }
      },
    });
    const traced = settled.catch((error: unknown) => {
      end();
      throw error;
    });

    return { settled: traced.then(() => entry), traced };
  };

  return {
    openTable: async (opener, params) => {
      // The wallet check of demo.md *Console refusals*, kind 2: a refused open sends nothing and gets no query id.
      const openTon = minTon('OpenTable', world.feePrices());
      const tonLow = await walletTonRefusal(world, walletOf(opener).address, openTon);
      if (tonLow !== null) {
        return { settled: Promise.resolve(tonLow), traced: Promise.resolve() };
      }
      lastQueryId += 1n;
      const queryId = lastQueryId;
      return open({ queryId, opener, params }, openTon);
    },
    addNewTables,
    openLog: () => [...log],
    pendingOpen: () => {
      const last = waiting.find(({ sent }) => sent.queryId === lastQueryId);

      return last === undefined ? null : { queryId: last.sent.queryId, openedAt: last.openedAt, expiresAt: last.expiresAt };
    },
    expireOpens: () => {
      const now = blockchain.now ?? 0;
      const expired = waiting.filter(({ expiresAt }) => now > expiresAt);
      waiting = waiting.filter(({ expiresAt }) => now <= expiresAt);
      expired.forEach(({ sent, expiresAt, resolve }) => {
        resolve(record(sent, { ok: false, code: 'C8', name: 'OpenNoReply', expiry: expiresAt }));
      });
    },
    stopOpenReplies: () => {
      repliesStopped = true;
    },
  };
};
