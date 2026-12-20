import { Address } from '@ton/core';
import { JettonMinter } from '@stdg/contracts-ts/src/gen/JettonMinter.gen';
import { DurableObject } from 'cloudflare:workers';
import { nowMs } from './clock';
import { FeePriceCache, feePricesOfMessage } from './fee-prices';
import { ConsoleLobby } from './console-lobby';
import { maintainerState, timeoutReserve } from './maintainer-state';
import { getterProvider } from './reads';
import { tonApiOf } from './ton-api';
import { BACKEND_VERSION } from './version';
import { maintainerWalletOf, WALLET_OBJECT_NAME } from './wallet-object';
import type { ConsoleMessage, FeePricesMessage, HelloMessage, MaintainerStatusMessage, WalletMessage } from '@stdg/backend-api';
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

// The most test player wallets of one console channel (architecture.md, *Console object*, step 2).
const MAX_WALLETS = 5;
// The close code and reason of a channel whose hello holds more than 5 wallets.
const TOO_MANY_WALLETS_CLOSE = { code: 1008, reason: 'expected at most 5 wallets' } as const;
const READ_AT_KEY = 'readAt';

/** The test player wallets of one console channel, from its hello: raw addresses. */
interface ChannelAttachment {
  readonly wallets: readonly string[];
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

// The addresses of a console hello (`ConsoleHello`), or null for another message.
const helloAddressesOf = (message: string | ArrayBuffer): unknown[] | null => {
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

  return Array.isArray(hello.addresses) ? hello.addresses : null;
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
  private readonly lobby: ConsoleLobby;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.api = tonApiOf(env);
    this.feePrices = new FeePriceCache(ctx.storage, this.api);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS jetton_wallets (owner TEXT PRIMARY KEY, wallet TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS console_state (id INTEGER PRIMARY KEY CHECK (id = 1), maintainer_ton TEXT);
      INSERT OR IGNORE INTO console_state (id) VALUES (1);
    `);
    this.lobby = new ConsoleLobby({
      sql: ctx.storage.sql,
      api: this.api,
      lobby: Address.parse(env.LOBBY_ADDRESS),
      wake: (table) =>
        this.tables()
          .getByName(table)
          .wake(null)
          .catch((error: unknown) => console.error('The wake of table %s failed: %o', table, error))
    });
  }

  /** Accepts the console channel of a browser, sends the hello message and starts the reads of each 5 s. */
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
    server.send(JSON.stringify(hello));
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(nowMs() + READ_INTERVAL_MS);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * True when the backend knows the `TableOpened` event of the table: the table is in the getter list
   * of the first start, or the console object folded its event. A read of the storage, with no TON request.
   *
   * @param address - The raw table address.
   */
  async isKnownOpenTable(address: string): Promise<boolean> {
    return this.lobby.has(rawOrNull(address) ?? address);
  }

  /**
   * Keeps the wallets of a console hello. A hello with more than 5 wallets closes the channel. When the
   * last read is 5 s old or older, it reads the chain now, so the new wallets get their data at once.
   */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const addresses = helloAddressesOf(message);
    if (addresses === null) {
      return;
    }
    if (addresses.length > MAX_WALLETS) {
      socket.close(TOO_MANY_WALLETS_CLOSE.code, TOO_MANY_WALLETS_CLOSE.reason);

      return;
    }

    const wallets = addresses.map(rawOrNull).filter((wallet) => wallet !== null);
    socket.serializeAttachment({ wallets } satisfies ChannelAttachment);
    const readAt = await this.ctx.storage.get<number>(READ_AT_KEY);
    if (readAt === undefined || nowMs() - readAt >= READ_INTERVAL_MS) {
      await this.readAndSend();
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

  // One read, then one console message to each channel. A failed read of the maintainer wallet gives
  // the state lost contact. A failed lobby read keeps the stored list and results. Each other failed
  // read sends nothing.
  private async readAndSend(): Promise<void> {
    await this.ctx.storage.put(READ_AT_KEY, nowMs());
    const sockets = this.ctx.getWebSockets();
    try {
      const wallets = [...new Set(sockets.flatMap(walletsOf))];
      const [status, blockTime, feePrices, walletData] = await Promise.all([
        this.maintainerStatus(),
        this.api.getBlockTime().then(async (time) => {
          await this.lobby.read(time).catch((error: unknown) => console.error('The lobby read of the console object failed: %o', error));
          // The window of the open results also passes while the lobby read fails.
          this.lobby.prune(time);

          return time;
        }),
        this.feePrices.get(),
        Promise.all(wallets.map((wallet) => this.readWallet(wallet)))
      ]);
      const maintainer = status(feePrices);
      const tables = this.lobby.tables();
      const results = this.lobby.results();
      sockets.forEach((socket) => {
        const own = new Set(walletsOf(socket));
        const message: ConsoleMessage = {
          kind: 'console',
          blockTime,
          feePrices,
          maintainer,
          tables,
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

    const stored = this.ctx.storage.sql
      .exec<{ maintainer_ton: string | null }>('SELECT maintainer_ton FROM console_state WHERE id = 1')
      .one().maintainer_ton;
    const ton = balance === null ? (stored ?? '0') : balance.toString();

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
}
