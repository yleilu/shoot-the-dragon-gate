import { Address } from '@ton/core';
import { JettonMinter } from '@stdg/contracts-ts/src/gen/JettonMinter.gen';
import { DurableObject } from 'cloudflare:workers';
import { activeSocketsOf, activityOf, activityReportOf, nextGraceEndOf } from './activity';
import { nowMs } from './clock';
import { FeePriceCache, feePricesOfMessage } from './fee-prices';
import { ConsoleLobby } from './console-lobby';
import { maintainerState, timeoutReserve } from './maintainer-state';
import { getterProvider } from './reads';
import { nextStepAt, RequestBudget } from './request-budget';
import { tonApiOf } from './ton-api';
import { BACKEND_VERSION } from './version';
import { maintainerWalletOf, WALLET_OBJECT_NAME } from './wallet-object';
import type { ConsoleMessage, FeePricesMessage, HelloMessage, MaintainerStatusMessage, WalletMessage } from '@stdg/backend-api';
import type { SocketActivity } from './activity';
import type { MaintainerState } from './maintainer-state';
import type { TableObject } from './table-object';
import type { TonApi } from './ton-api';
import type { WalletObject } from './wallet-object';

/** The name of the one console object. Each caller gets it with `getByName(CONSOLE_OBJECT_NAME)`. */
export const CONSOLE_OBJECT_NAME = 'console';

// The console object reads the chain about every 5 s while an active console channel is open (architecture.md, *Console object*).
const READ_INTERVAL_MS = 5_000;

/**
 * The request budget of the console object in one 1 s step (architecture.md, *Request rate*). A read
 * takes 4 requests, so a fee price read waits for the next step.
 */
export const CONSOLE_REQUESTS_PER_STEP = 4;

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
  /** True after the channel got its first console message. */
  readonly sent?: boolean;
  readonly activity: SocketActivity;
}

// The activity of a channel with no activity in its attachment. Such a channel counts as idle, as in `activeSocketsOf`.
const NO_ACTIVITY: SocketActivity = { openedAt: 0, state: 'idle' };

// The close code and reason of a channel whose first read failed (architecture.md, *TON HTTP API*, **Failed reads**).
const READ_FAILED_CLOSE = { code: 4001, reason: 'readFailed' } as const;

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

// True after the channel got its first console message.
const hasSent = (socket: WebSocket): boolean => {
  const attachment: unknown = socket.deserializeAttachment();

  return typeof attachment === 'object' && attachment !== null && 'sent' in attachment && attachment.sent === true;
};

// The attachment of a channel. A write of a changed attachment keeps the other fields.
const attachmentOf = (socket: WebSocket): ChannelAttachment => ({
  wallets: walletsOf(socket),
  sent: hasSent(socket),
  activity: activityOf(socket.deserializeAttachment()) ?? NO_ACTIVITY
});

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
 * data, the wallet data and the maintainer status about every 5 s while an active console channel is
 * open, and sends one console message to each channel, active or idle, after each read. It keeps the
 * lobby table list, so the relay knows each open table with no request (*Player message relay*).
 */
export class ConsoleObject extends DurableObject<Env> {
  private readonly api: TonApi;
  private readonly feePrices: FeePriceCache;
  private readonly lobby: ConsoleLobby;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // The reads count in the budget and never wait. A fee price read waits for a step with room.
    const pacedApi = tonApiOf(env, new RequestBudget(CONSOLE_REQUESTS_PER_STEP));
    this.api = pacedApi.unpaced();
    this.feePrices = new FeePriceCache(ctx.storage, pacedApi);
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
    server.serializeAttachment({ wallets: [], sent: false, activity: { openedAt: nowMs(), state: null } } satisfies ChannelAttachment);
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
   * An activity report keeps its state (architecture.md, *Idle connections*): see `report`.
   */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const state = activityReportOf(message);
    if (state !== null) {
      await this.report(socket, state);

      return;
    }

    const addresses = helloAddressesOf(message);
    if (addresses === null) {
      return;
    }
    if (addresses.length > MAX_WALLETS) {
      socket.close(TOO_MANY_WALLETS_CLOSE.code, TOO_MANY_WALLETS_CLOSE.reason);

      return;
    }

    const wallets = addresses.map(rawOrNull).filter((wallet) => wallet !== null);
    socket.serializeAttachment({ ...attachmentOf(socket), wallets } satisfies ChannelAttachment);
    await this.readIfDue();
  }

  // Keeps the reported state of a channel. An active report reads at once when the last read is 5 s
  // old or older. Then the alarm follows the active channels. A report of the stored state changes nothing.
  private async report(socket: WebSocket, state: NonNullable<SocketActivity['state']>): Promise<void> {
    const attachment = attachmentOf(socket);
    if (attachment.activity.state === state) {
      return;
    }

    socket.serializeAttachment({ ...attachment, activity: { ...attachment.activity, state } } satisfies ChannelAttachment);
    if (state === 'active') {
      await this.readIfDue();
    }

    await this.scheduleAlarm();
  }

  /** Sets the alarm again for the channels that stay. The closed WebSocket is no longer in `getWebSockets()`. */
  override async webSocketClose(): Promise<void> {
    await this.scheduleAlarm();
  }

  /**
   * The read of each 5 s while an active channel is open, and the read of old fee prices in a later 1 s
   * step. With no active channel, it reads nothing and sets no alarm.
   */
  override async alarm(): Promise<void> {
    if (activeSocketsOf(this.ctx.getWebSockets(), nowMs()).length === 0) {
      return;
    }

    await this.readIfDue();
    const nextRead = ((await this.ctx.storage.get<number>(READ_AT_KEY)) ?? nowMs()) + READ_INTERVAL_MS;
    await this.feePrices.refresh(nextRead).catch((error: unknown) => console.error('The fee price read of the console object failed: %o', error));
    await this.scheduleAlarm();
  }

  // The read when the last read is 5 s old or older.
  private async readIfDue(): Promise<void> {
    const readAt = await this.ctx.storage.get<number>(READ_AT_KEY);
    if (readAt === undefined || nowMs() - readAt >= READ_INTERVAL_MS) {
      await this.readAndSend();
    }
  }

  // The alarm runs only with an active channel (architecture.md, *Idle connections*): at the next read,
  // at the next 1 s step for old fee prices, and at the end of a grace time, whichever is first. With no
  // active channel, it deletes the alarm. The alarm is never in the past.
  private async scheduleAlarm(): Promise<void> {
    const now = nowMs();
    const sockets = this.ctx.getWebSockets();
    if (activeSocketsOf(sockets, now).length === 0) {
      await this.ctx.storage.deleteAlarm();

      return;
    }

    const nextRead = ((await this.ctx.storage.get<number>(READ_AT_KEY)) ?? now) + READ_INTERVAL_MS;
    const feeAt = (await this.feePrices.isOld()) ? nextStepAt(now) : null;
    // A channel in its grace time stops to count at the grace end, so the object checks again then.
    const graceEndAt = nextGraceEndOf(sockets, now);
    const at = [feeAt, graceEndAt].reduce<number>((earliest, other) => (other === null ? earliest : Math.min(earliest, other)), nextRead);
    await this.ctx.storage.setAlarm(Math.max(at, now));
  }

  // One read, then one console message to each channel. One request reads the accounts of the
  // maintainer wallet and of GameLobby. Its failure gives the state lost contact and keeps the stored
  // list and results. Each other failed read sends nothing, and closes each channel with no console
  // message yet.
  private async readAndSend(): Promise<void> {
    await this.ctx.storage.put(READ_AT_KEY, nowMs());
    const sockets = this.ctx.getWebSockets();
    const maintainer = maintainerWalletOf(this.env.MAINTAINER_SECRET_KEY).wallet.address.toRawString();
    const lobby = Address.parse(this.env.LOBBY_ADDRESS).toRawString();
    const jettonMaster = Address.parse(this.env.JETTON_MASTER_ADDRESS).toRawString();
    try {
      const wallets = [...new Set(sockets.flatMap(walletsOf))];
      const [accounts, blockTime, feePrices, walletData, timeouts] = await Promise.all([
        this.api.getAccountStates([maintainer, lobby]).catch((error: unknown) => {
          console.error('The read of the maintainer wallet and GameLobby failed: %o', error);

          return null;
        }),
        this.api.getBlockTime(),
        this.feePrices.get(),
        this.readWallets(wallets),
        this.timeoutStats()
      ]);
      const lobbyAccount = accounts === null ? undefined : accounts.get(lobby);
      if (lobbyAccount !== undefined) {
        await this.lobby.read(blockTime, lobbyAccount.lastLt).catch((error: unknown) => console.error('The lobby read of the console object failed: %o', error));
      }

      // The window of the open results also passes while the lobby read fails.
      this.lobby.prune(blockTime);
      const maintainerAccount = accounts === null ? undefined : accounts.get(maintainer);
      const status = this.maintainerStatus(maintainer, maintainerAccount === undefined ? null : maintainerAccount.balance, timeouts, feePrices);
      const tables = this.lobby.tables();
      const results = this.lobby.results();
      sockets.forEach((socket) => {
        const own = new Set(walletsOf(socket));
        const message: ConsoleMessage = {
          kind: 'console',
          blockTime,
          lobby,
          jettonMaster,
          feePrices,
          maintainer: status,
          tables,
          openResults: results.filter(({ opener }) => own.has(opener)).map(({ result }) => result),
          wallets: walletData.filter(({ address }) => own.has(address))
        };
        // A channel can close during the read. Its failed send does not stop the other channels.
        try {
          socket.send(JSON.stringify(message));
          socket.serializeAttachment({ ...attachmentOf(socket), sent: true } satisfies ChannelAttachment);
        } catch (error) {
          console.error('The send of a console message failed: %o', error);
        }
      });
    } catch (error) {
      // A channel whose first read failed closes. A channel that got a console message stays open, and
      // the next read time tries again.
      console.error('The read of the console object failed: %o', error);
      sockets.filter((socket) => !hasSent(socket)).forEach((socket) => socket.close(READ_FAILED_CLOSE.code, READ_FAILED_CLOSE.reason));
    }
  }

  // The maintainer status from the balance of the maintainer wallet (null after a failed read), the
  // Timeout values of the wallet object and the fee prices.
  private maintainerStatus(
    address: string,
    balance: bigint | null,
    timeouts: Pick<MaintainerStatusMessage, 'timeoutsSent' | 'lastTimeout'>,
    prices: FeePricesMessage
  ): MaintainerStatusMessage {
    if (balance !== null) {
      this.ctx.storage.sql.exec('UPDATE console_state SET maintainer_ton = ? WHERE id = 1', balance.toString());
    }

    const stored = this.ctx.storage.sql
      .exec<{ maintainer_ton: string | null }>('SELECT maintainer_ton FROM console_state WHERE id = 1')
      .one().maintainer_ton;
    const ton = balance === null ? (stored ?? '0') : balance.toString();

    return {
      address,
      ton,
      ...timeouts,
      state: STATE_TEXT[maintainerState(balance, timeoutReserve(feePricesOfMessage(prices)))]
    };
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

  // The seqno, the TON balance and the DGS balance of each test player wallet: one request for the
  // wallets and one for their jetton wallets. The address of each jetton wallet comes from the getter
  // of the jetton master one time.
  private async readWallets(addresses: readonly string[]): Promise<WalletMessage[]> {
    if (addresses.length === 0) {
      return [];
    }

    const [states, owned] = await Promise.all([
      this.api.getWalletStates(addresses),
      Promise.all(addresses.map(async (address) => ({ address, jettonWallet: await this.jettonWalletOf(address) })))
    ]);
    const balances = await this.api.getJettonBalances(owned.map(({ jettonWallet }) => jettonWallet));

    return owned.map(({ address, jettonWallet }) => {
      const state = states.get(address);
      const dgs = balances.get(jettonWallet);

      return {
        address,
        seqno: state === undefined ? 0 : state.seqno,
        ton: (state === undefined ? 0n : state.balance).toString(),
        dgs: (dgs ?? 0n).toString()
      };
    });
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
