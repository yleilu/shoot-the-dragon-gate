import { Address } from '@ton/core';
import { JettonMinter } from '@stdg/contracts-ts/src/gen/JettonMinter.gen';
import { DurableObject } from 'cloudflare:workers';
import { nowMs } from './clock';
import { FeePriceCache, feePricesOfMessage } from './fee-prices';
import { lobbyEventsOf } from './lobby-events';
import { readLobbyTableList } from './lobby-tables';
import { maintainerState, timeoutReserve } from './maintainer-state';
import { getterProvider } from './reads';
import { tonApiOf } from './ton-api';
import { BACKEND_VERSION } from './version';
import { maintainerWalletOf, WALLET_OBJECT_NAME } from './wallet-object';
import type {
  ConsoleMessage,
  FeePricesMessage,
  HelloMessage,
  MaintainerStatusMessage,
  OpenResultMessage,
  WalletMessage
} from '@stdg/backend-api';
import type { LobbyEvent } from './lobby-events';
import type { MaintainerState } from './maintainer-state';
import type { TableObject } from './table-object';
import type { TonApi } from './ton-api';
import type { WalletObject } from './wallet-object';

/** The name of the one console object. Each caller gets it with `getByName(CONSOLE_OBJECT_NAME)`. */
export const CONSOLE_OBJECT_NAME = 'console';

// The console object reads the chain about every 5 s while a console channel is open (architecture.md, *Console object*).
const READ_INTERVAL_MS = 5_000;

const STATE_TEXT: Readonly<Record<MaintainerState, MaintainerStatusMessage['state']>> = {
  ok: 'ok',
  low: 'low',
  tooLow: 'too low',
  lostContact: 'lost contact'
};

interface StateRow extends Record<string, SqlStorageValue> {
  lobby_lt: string | null;
  maintainer_ton: string | null;
}

/** The test player wallets of one console channel, from its hello: raw addresses. */
interface ChannelAttachment {
  readonly wallets: readonly string[];
}

/** One open result with the raw address of its opener. */
interface StoredResult {
  readonly opener: string;
  readonly result: OpenResultMessage;
}

const rawOrNull = (text: unknown): string | null => {
  if (typeof text !== 'string') {
    return null;
  }

  try {
    return Address.parse(text).toRawString();
  } catch {
    return null;
  }
};

// The wallets of a channel: the addresses of its hello, or none before the hello.
const walletsOf = (socket: WebSocket): readonly string[] => {
  const attachment: unknown = socket.deserializeAttachment();
  if (typeof attachment !== 'object' || attachment === null || !('wallets' in attachment) || !Array.isArray(attachment.wallets)) {
    return [];
  }

  return attachment.wallets.filter((wallet): wallet is string => typeof wallet === 'string');
};

// The wallets of a console hello (`ConsoleHello`), as raw addresses, or null for another message.
const helloWalletsOf = (message: string | ArrayBuffer): string[] | null => {
  if (typeof message !== 'string') {
    return null;
  }

  let hello: unknown;
  try {
    hello = JSON.parse(message);
  } catch {
    return null;
  }
  if (typeof hello !== 'object' || hello === null || !('kind' in hello) || hello.kind !== 'wallets' || !('addresses' in hello)) {
    return null;
  }

  return Array.isArray(hello.addresses) ? hello.addresses.map(rawOrNull).filter((wallet) => wallet !== null) : null;
};

/**
 * The console object of the testnet console (architecture.md, *Console object*). It reads the lobby
 * data, the wallet data and the maintainer status about every 5 s while a console channel is open,
 * and sends one console message to each channel after each read. It keeps the lobby table list, so
 * the relay knows each open table with no request (*Player message relay*).
 */
export class ConsoleObject extends DurableObject<Env> {
  private readonly api: TonApi;
  private readonly feePrices: FeePriceCache;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.api = tonApiOf(env);
    this.feePrices = new FeePriceCache(ctx.storage, this.api);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS lobby_tables (position INTEGER PRIMARY KEY AUTOINCREMENT, address TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS open_results (position INTEGER PRIMARY KEY AUTOINCREMENT, opener TEXT NOT NULL, result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jetton_wallets (owner TEXT PRIMARY KEY, wallet TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS console_state (id INTEGER PRIMARY KEY CHECK (id = 1), lobby_lt TEXT, maintainer_ton TEXT);
      INSERT OR IGNORE INTO console_state (id) VALUES (1);
    `);
  }

  /** Accepts the console channel of a browser and sends the hello message. The reads start at the console hello. */
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
    server.send(JSON.stringify(hello));

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * True when the backend knows the `TableOpened` event of the table: the table is in the getter list
   * of the first start, or the console object folded its event. A read of the storage, with no TON request.
   *
   * @param address - The raw table address.
   */
  async isKnownOpenTable(address: string): Promise<boolean> {
    return this.ctx.storage.sql.exec('SELECT 1 FROM lobby_tables WHERE address = ?', rawOrNull(address) ?? address).toArray().length > 0;
  }

  /** Keeps the wallets of a console hello, reads the chain and sends a console message to each channel. */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const wallets = helloWalletsOf(message);
    if (wallets === null) {
      return;
    }

    socket.serializeAttachment({ wallets } satisfies ChannelAttachment);
    await this.readAndSend();
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(nowMs() + READ_INTERVAL_MS);
    }
  }

  /** Stops the reads when the last channel closed. The closed WebSocket is no longer in `getWebSockets()`. */
  override async webSocketClose(): Promise<void> {
    if (this.ctx.getWebSockets().length === 0) {
      await this.ctx.storage.deleteAlarm();
    }
  }

  /** The read of each 5 s while a channel is open. With no channel, it reads nothing and sets no alarm. */
  override async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length === 0) {
      return;
    }

    await this.readAndSend();
    await this.ctx.storage.setAlarm(nowMs() + READ_INTERVAL_MS);
  }

  // One read, then one console message to each channel. A failed read sends nothing. A failed read of
  // the maintainer wallet alone gives the state lost contact.
  private async readAndSend(): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    try {
      const wallets = [...new Set(sockets.flatMap(walletsOf))];
      const [status, blockTime, feePrices, walletData] = await Promise.all([
        this.maintainerStatus(),
        this.api.getBlockTime(),
        this.feePrices.get(),
        Promise.all(wallets.map((wallet) => this.readWallet(wallet))),
        this.readLobby()
      ]);
      const maintainer = status(feePrices);
      const tables = this.ctx.storage.sql.exec<{ address: string }>('SELECT address FROM lobby_tables ORDER BY position').toArray();
      const results = this.storedResults();
      sockets.forEach((socket) => {
        const own = new Set(walletsOf(socket));
        const message: ConsoleMessage = {
          kind: 'console',
          blockTime,
          feePrices,
          maintainer,
          tables: tables.map(({ address }) => address),
          openResults: results.filter(({ opener }) => own.has(opener)).map(({ result }) => result),
          wallets: walletData.filter(({ address }) => own.has(address))
        };
        // A channel can close during the read. Its failed send does not stop the other channels.
        try {
          socket.send(JSON.stringify(message));
        } catch (error) {
          console.error('The send of a console message failed: %o', error);
        }
      });
    } catch (error) {
      console.error('The read of the console object failed: %o', error);
    }
  }

  private storedResults(): StoredResult[] {
    return this.ctx.storage.sql
      .exec<{ opener: string; result: string }>('SELECT opener, result FROM open_results ORDER BY position')
      .toArray()
      .map(({ opener, result }) => ({ opener, result: JSON.parse(result) as OpenResultMessage }));
  }

  private state(): StateRow {
    return this.ctx.storage.sql.exec<StateRow>('SELECT lobby_lt, maintainer_ton FROM console_state WHERE id = 1').one();
  }

  // Reads the balance of the maintainer wallet and the Timeout values of the wallet object. The state
  // needs the fee prices, so the result is a function of them.
  private async maintainerStatus(): Promise<(prices: FeePricesMessage) => MaintainerStatusMessage> {
    const address = maintainerWalletOf(this.env.MAINTAINER_SECRET_KEY).wallet.address.toRawString();
    const [balance, timeouts] = await Promise.all([
      this.api.getAccountState(address).then(
        ({ balance: ton }) => ton,
        (error: unknown) => {
          console.error('The read of the maintainer wallet failed: %o', error);

          return null;
        }
      ),
      this.timeoutStats()
    ]);
    if (balance !== null) {
      this.ctx.storage.sql.exec('UPDATE console_state SET maintainer_ton = ? WHERE id = 1', balance.toString());
    }

    const ton = balance === null ? (this.state().maintainer_ton ?? '0') : balance.toString();

    return (prices) => ({
      address,
      ton,
      ...timeouts,
      state: STATE_TEXT[maintainerState(balance, timeoutReserve(feePricesOfMessage(prices)))]
    });
  }

  // The Timeout count and the last Timeout of the maintainer wallet, from the wallet object (architecture.md,
  // *Wallet object*). The state of the last Timeout comes from the table object of its table.
  private async timeoutStats(): Promise<Pick<MaintainerStatusMessage, 'timeoutsSent' | 'lastTimeout'>> {
    // The generated type of a binding to a class of this Worker has no class type, so it comes from this cast.
    const wallets = this.env.WALLET as unknown as DurableObjectNamespace<WalletObject>;
    const { timeoutCount, lastTimeout } = await wallets.getByName(WALLET_OBJECT_NAME).stats();
    if (lastTimeout === null) {
      return { timeoutsSent: timeoutCount, lastTimeout: null };
    }

    const { table, roundId, sentAt } = lastTimeout;
    const ofTable = await this.tables().getByName(table).lastTimeout();
    const state = ofTable !== null && ofTable.sentAt === sentAt ? ofTable.state : 'sent';

    return { timeoutsSent: timeoutCount, lastTimeout: { table, timeout: { roundId: roundId.toString(), sentAt, state } } };
  }

  private tables(): DurableObjectNamespace<TableObject> {
    // The generated type of a binding to a class of this Worker has no class type, so it comes from this cast.
    return this.env.TABLES as unknown as DurableObjectNamespace<TableObject>;
  }

  // The seqno, the TON balance and the DGS balance of a test player wallet. The address of its jetton
  // wallet comes from the getter of the jetton master one time.
  private async readWallet(address: string): Promise<WalletMessage> {
    const [{ seqno, balance }, jettonWallet] = await Promise.all([this.api.getWalletInformation(address), this.jettonWalletOf(address)]);
    const dgs = await this.api.getJettonBalance(jettonWallet);

    return { address, seqno, ton: balance.toString(), dgs: dgs.toString() };
  }

  private async jettonWalletOf(owner: string): Promise<string> {
    const stored = this.ctx.storage.sql.exec<{ wallet: string }>('SELECT wallet FROM jetton_wallets WHERE owner = ?', owner).toArray().at(0);
    if (stored !== undefined) {
      return stored.wallet;
    }

    const master = Address.parse(this.env.JETTON_MASTER_ADDRESS);
    const wallet = await JettonMinter.fromAddress(master).getWalletAddress(getterProvider(this.api, master.toRawString()), Address.parse(owner));
    this.ctx.storage.sql.exec('INSERT OR IGNORE INTO jetton_wallets (owner, wallet) VALUES (?, ?)', owner, wallet.toRawString());

    return wallet.toRawString();
  }

  // At the first start, the list from the getters, from the lt that the object read first. Then the
  // fold of the transactions of GameLobby after the stored lt (architecture.md, *Console object*).
  private async readLobby(): Promise<void> {
    const lobby = Address.parse(this.env.LOBBY_ADDRESS);
    if (this.state().lobby_lt === null) {
      const { lastLt } = await this.api.getAccountState(lobby.toRawString());
      const list = await readLobbyTableList(this.api, lobby);
      // Another read can build the list during the waits. The first list stays.
      if (this.state().lobby_lt === null) {
        list.forEach((table) => this.ctx.storage.sql.exec('INSERT OR IGNORE INTO lobby_tables (address) VALUES (?)', table));
        this.ctx.storage.sql.exec('UPDATE console_state SET lobby_lt = ? WHERE id = 1', lastLt.toString());
      }
    }

    const fromLt = BigInt(this.state().lobby_lt ?? '0');
    const { lastLt } = await this.api.getAccountState(lobby.toRawString());
    if (lastLt <= fromLt) {
      return;
    }

    const transactions = await this.api.getTransactions(lobby.toRawString(), fromLt);
    const folds = await Promise.all(
      transactions.map(async ({ lt, ...transaction }) => ({ lt, results: await this.resultsOf(lobbyEventsOf({ lt, ...transaction })) }))
    );
    const added = this.fold(folds);
    await Promise.all(
      added.map((table) =>
        this.tables()
          .getByName(table)
          .wake(null)
          .catch((error: unknown) => console.error('The wake of table %s failed: %o', table, error))
      )
    );
  }

  // The open result of each event, and the table of each TableOpened. The exit code of a bounced
  // deploy comes from the failed transaction of the table in the trace of the bounce.
  private async resultsOf(events: readonly LobbyEvent[]): Promise<{ readonly table: string | null; readonly stored: StoredResult | null }[]> {
    return Promise.all(
      events.map(async (event) => {
        const queryId = event.queryId.toString();
        switch (event.kind) {
          case 'opened':
            return {
              table: event.table,
              stored: event.opener === null ? null : { opener: event.opener, result: { kind: 'opened', queryId, table: event.table } }
            };
          case 'refused':
            return { table: null, stored: { opener: event.opener, result: { kind: 'refused', queryId, exitCode: event.exitCode } } };
          case 'accepted':
            return { table: null, stored: { opener: event.opener, result: { kind: 'accepted', queryId, openedAt: event.openedAt } } };
          case 'bounced': {
            const failed = await this.api.findTraceTransaction(event.bounceHash, event.table);
            if (failed === null || failed.exitCode === null) {
              throw new Error(`The trace of the bounce ${event.bounceHash} has no failed transaction of table ${event.table} yet`);
            }

            return { table: null, stored: { opener: event.opener, result: { kind: 'bounced', queryId, exitCode: failed.exitCode } } };
          }
        }
      })
    );
  }

  // Applies the transactions after the stored lt, and stores the lt of the last one. The object runs
  // no other call between the read of the lt and the writes, so a fact counts one time only.
  // Returns each table that the fold added to the list.
  private fold(folds: readonly { readonly lt: bigint; readonly results: readonly { readonly table: string | null; readonly stored: StoredResult | null }[] }[]): string[] {
    const fromLt = BigInt(this.state().lobby_lt ?? '0');
    const added: string[] = [];
    let lastLt = fromLt;
    folds
      .filter(({ lt }) => lt > fromLt)
      .forEach(({ lt, results }) => {
        results.forEach(({ table, stored }) => {
          if (table !== null && this.ctx.storage.sql.exec('INSERT OR IGNORE INTO lobby_tables (address) VALUES (?)', table).rowsWritten > 0) {
            added.push(table);
          }
          if (stored !== null) {
            this.ctx.storage.sql.exec('INSERT INTO open_results (opener, result) VALUES (?, ?)', stored.opener, JSON.stringify(stored.result));
          }
        });
        lastLt = lt > lastLt ? lt : lastLt;
      });
    this.ctx.storage.sql.exec('UPDATE console_state SET lobby_lt = ? WHERE id = 1', lastLt.toString());

    return added;
  }
}
