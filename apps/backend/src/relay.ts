import { Address, Cell, contractAddress, loadMessage, loadOutList } from '@ton/core';
import { WalletContractV5R1 } from '@ton/ton';
import { JettonMinter } from '@stdg/contracts-ts/src/gen/JettonMinter.gen';
import { Join, Leave, Pass } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { AskToTransfer } from '@stdg/contracts-ts/src/gen/JettonWallet.gen';
import { nowMs } from './clock';
import { getterProvider } from './reads';
import { TonApiError } from './ton-api';
import type { Message, MessageRelaxed } from '@ton/core';
import type { RelayRequest, RelayResponse } from '@stdg/backend-api';
import type { RelayedAction, RelayedMessage } from './chain-search';
import type { KnownOpenTables, LobbyTableCache, TargetCheck } from './lobby-tables';
import type { TableObject } from './table-object';
import type { TonApi } from './ton-api';

// The player message relay (architecture.md, *Player message relay*).

/** The dependencies of the relay. The caches live as long as the caller keeps them. */
export interface RelayDeps {
  readonly api: TonApi;
  readonly lobby: Address;
  readonly jettonMaster: Address;
  readonly lobbyTables: LobbyTableCache;
  /** The raw address of each wallet that passed the code check with an active account. */
  readonly v5r1Wallets: Set<string>;
  /** The raw address of the jetton wallet of each player wallet, keyed by the raw player wallet address. */
  readonly jettonWallets: Map<string, string>;
  readonly knownOpenTables: KnownOpenTables;
  readonly tables: DurableObjectNamespace<TableObject>;
}

/**
 * The hash of the code cell of wallet v5r1, as lowercase hex (`demo.md`, *Wallets*). The code cell
 * does not depend on the key.
 */
export const V5R1_CODE_HASH: string = WalletContractV5R1.create({ workchain: 0, publicKey: Buffer.alloc(32) })
  .init.code.hash()
  .toString('hex');

// The opcode of a signed external request of wallet v5r1 ("sign").
const SIGNED_EXTERNAL = 0x7369676e;
// The wallet id, the expiry time and the seqno of a signed request: 3 values of 32 bits.
const SIGNED_HEADER_BITS = 96;
// The expiry time of the messages of the wallets of this game: 60 s after the send. The table object
// searches for a relayed message until 7 s after that time.
const RELAYED_EXPIRY_MS = 60_000;
// The bits of the prefix of a message body.
const PREFIX_BITS = 32;

const refused = (error: string): RelayResponse => ({ ok: false, error });

// The code of the wallet that gets the message, and whether its account is active.
const walletCodeOf = async (message: Message, api: TonApi): Promise<{ readonly hash: string; readonly active: boolean } | null> => {
  if (message.info.type !== 'external-in') {
    return null;
  }

  const { dest } = message.info;
  const { status, code } = await api.getAccountState(dest.toRawString());
  // The chain ignores a state init on an active account, so the code of the account decides.
  if (status === 'active') {
    return code === null ? null : { hash: Cell.fromBase64(code).hash().toString('hex'), active: true };
  }

  const { init } = message;
  if (init === null || init === undefined || init.code === null || init.code === undefined || !contractAddress(0, init).equals(dest)) {
    return null;
  }

  return { hash: init.code.hash().toString('hex'), active: false };
};

/**
 * The wallet code check of the relay. An active account gives the hash of its code. An account that
 * is not active gives the hash of the code of the state init of the message, when the state init has
 * the address of the account.
 *
 * @param message - The external message.
 * @param api - The TON HTTP API client.
 * @returns The code hash as lowercase hex, or null when the relay must refuse the message.
 */
export const walletCodeHash = async (message: Message, api: TonApi): Promise<string | null> => {
  const code = await walletCodeOf(message, api);

  return code === null ? null : code.hash;
};

const messageOf = (boc: string): Message | null => {
  try {
    return loadMessage(Cell.fromBase64(boc).beginParse());
  } catch {
    return null;
  }
};

// The internal messages of a signed request of wallet v5r1. Null for a different body, for an
// action that is not a message send, and for the extended actions of wallet v5r1.
const internalMessagesOf = (body: Cell): MessageRelaxed[] | null => {
  try {
    const slice = body.beginParse();
    if (slice.loadUint(32) !== SIGNED_EXTERNAL) {
      return null;
    }

    slice.skip(SIGNED_HEADER_BITS);
    const actions = slice.loadMaybeRef();
    if (slice.loadBit()) {
      return null;
    }

    const list = actions === null ? [] : loadOutList(actions.beginParse());
    const messages = list.flatMap((action) => (action.type === 'sendMsg' && action.outMsg.info.type === 'internal' ? [action.outMsg] : []));

    return messages.length === list.length ? messages : null;
  } catch {
    return null;
  }
};

const ACTION_OF_PREFIX = new Map<number, RelayedAction>([
  [Pass.PREFIX, 'pass'],
  [Leave.PREFIX, 'leave'],
  [Join.PREFIX, 'join']
]);

/**
 * The action of the body of an internal message to a table: Pass, Leave or Join by the 32-bit prefix.
 * Each other body gives null.
 *
 * @param body - The body of the message.
 * @returns The action, or null.
 */
export const actionOf = (body: Cell): RelayedAction | null => {
  const slice = body.beginParse();

  return slice.remainingBits < PREFIX_BITS ? null : (ACTION_OF_PREFIX.get(slice.preloadUint(PREFIX_BITS)) ?? null);
};

const askToTransferOf = (body: Cell): AskToTransfer | null => {
  try {
    return AskToTransfer.fromSlice(body.beginParse());
  } catch {
    return null;
  }
};

// The jetton wallet of a player wallet, from `get_wallet_address` of the jetton master, one time for
// each player wallet. Null when the getter fails.
const jettonWalletOf = async (wallet: Address, deps: RelayDeps): Promise<string | null> => {
  const key = wallet.toRawString();
  const cached = deps.jettonWallets.get(key);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const master = JettonMinter.fromAddress(deps.jettonMaster);
    const address = (await master.getWalletAddress(getterProvider(deps.api, deps.jettonMaster.toRawString()), wallet)).toRawString();
    deps.jettonWallets.set(key, address);

    return address;
  } catch (error) {
    if (error instanceof TonApiError) {
      throw error;
    }

    return null;
  }
};

interface Target {
  /** The raw table address, or null for a message to GameLobby. */
  readonly table: string | null;
  readonly check: TargetCheck;
  /** The action of the message to the table, or null. */
  readonly action: RelayedAction | null;
}

// The target of one internal message: GameLobby, a lobby table, or a lobby table as the
// `transferRecipient` of a deposit through the jetton wallet of the player. A deposit sends the
// excesses to the player wallet (`contracts/jetton.md`, *Deposit*, step 1). A known or cached table
// needs no read of the jetton wallet address.
const targetOf = async ({ info, body }: MessageRelaxed, wallet: Address, deps: RelayDeps): Promise<Target> => {
  if (info.type !== 'internal') {
    return { table: null, check: 'refused', action: null };
  }
  if (info.dest.equals(deps.lobby)) {
    return { table: null, check: 'checked', action: null };
  }

  const dest = info.dest.toRawString();
  const transfer = askToTransferOf(body);
  if (transfer !== null && !deps.lobbyTables.has(dest)) {
    if (await deps.knownOpenTables.has(dest)) {
      return { table: dest, check: 'known', action: null };
    }
    if (dest === (await jettonWalletOf(wallet, deps))) {
      if (transfer.sendExcessesTo === null || !transfer.sendExcessesTo.equals(wallet)) {
        return { table: null, check: 'refused', action: null };
      }

      const table = transfer.transferRecipient.toRawString();

      return { table, check: await deps.lobbyTables.checkTarget(table, deps.api, deps.knownOpenTables), action: null };
    }
  }

  return { table: dest, check: await deps.lobbyTables.checkTarget(dest, deps.api, deps.knownOpenTables), action: actionOf(body) };
};

// Wakes the table object of each table whose TableOpened event the backend knows, with the hash, the
// expiry time, the player wallet and the action of the message to that table. A failed wake changes
// nothing for the sent message.
const wakeKnownTables = async (
  targets: readonly Target[],
  message: Omit<RelayedMessage, 'action'>,
  deps: RelayDeps
): Promise<void> => {
  const tables = new Map<string, { readonly check: TargetCheck; readonly action: RelayedAction | null }>();
  targets.forEach(({ table, check, action }) => {
    if (table === null) {
      return;
    }

    const before = tables.get(table);
    // A known check wins. The first action of a table wins.
    tables.set(table, { check: before?.check === 'known' ? 'known' : check, action: before?.action ?? action });
  });

  await Promise.all(
    [...tables].map(async ([table, { check, action }]) => {
      if (check !== 'known' && !(await deps.knownOpenTables.has(table))) {
        return;
      }

      try {
        await deps.tables.getByName(table).wake({ ...message, action });
      } catch (error) {
        console.error('The wake of table %s after the relay failed: %o', table, error);
      }
    })
  );
};

/**
 * Checks a signed external message of a test player wallet, sends it unchanged through the TON HTTP
 * API, and wakes the table object of each table of the message whose `TableOpened` event the backend
 * knows.
 *
 * @param request - The BOC as base64.
 * @param deps - The TON HTTP API client, the addresses of the game, the caches and the table objects.
 * @returns The message hash, or the error of a failed check. A failed request to the TON HTTP API throws `TonApiError`.
 */
export const relayBoc = async ({ boc }: RelayRequest, deps: RelayDeps): Promise<RelayResponse> => {
  const message = messageOf(boc);
  if (message === null || message.info.type !== 'external-in') {
    return refused('the BOC is not one external message');
  }

  const wallet = message.info.dest;
  if (!deps.v5r1Wallets.has(wallet.toRawString())) {
    const code = await walletCodeOf(message, deps.api);
    if (code === null || code.hash !== V5R1_CODE_HASH) {
      return refused('the wallet does not have the code of wallet v5r1');
    }
    if (code.active) {
      deps.v5r1Wallets.add(wallet.toRawString());
    }
  }

  const internals = internalMessagesOf(message.body);
  if (internals === null || internals.length === 0) {
    return refused('the BOC is not a signed request of wallet v5r1 with internal messages only');
  }

  const targets: Target[] = [];
  for (const internal of internals) {
    const target = await targetOf(internal, wallet, deps);
    if (target.check === 'refused') {
      return refused('a message goes to an address that is not a contract of this game');
    }

    targets.push(target);
  }

  const hash = await deps.api.sendBoc(boc);
  await wakeKnownTables(targets, { hash, expiresAt: nowMs() + RELAYED_EXPIRY_MS, wallet: wallet.toRawString() }, deps);

  return { ok: true, hash };
};
