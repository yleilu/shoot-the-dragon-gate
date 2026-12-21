import { Address } from '@ton/core';
import type { ConsoleMessage, StateMessage } from '@stdg/backend-api';
import { CLIENT_VERSION, majorMinor } from '../../version';
import type { Clock, Timer } from '../clock';
import type { ChainConnection, ChainSnapshot, ConsoleRefusal, PlayerResult, TestKeysControl } from '../types';
import { browserConnect } from './channel';
import type { Connect } from './channel';
import { openConsoleChannel } from './console-channel';
import { clearTestKeys, createTestKeys, exportTestKeys, loadTestKeys } from './keys';
import type { TestKeys } from './keys';
import { createOpenTracker } from './opens';
import { createRelay } from './relay-client';
import type { Fetch } from './relay-client';
import { createWalletSender, depositMessage, openMessage, tableMessages } from './sends';
import type { BuildOutgoing } from './sends';
import { mismatchedBackend, outOfDateVersion, tableViewOf, testnetSnapshot } from './snapshot';
import type { TableChannelState, TestnetState } from './snapshot';
import { openTableChannel } from './table-channel';

export interface TestnetOptions {
  readonly backendUrl: string;
  /** The address of GameLobby, for the open. `null` when the build has none: the open then fails. */
  readonly lobby: string | null;
  /** The address of the jetton master of DGS, for the Deposit. `null` when the build has none: the Deposit then fails. */
  readonly jettonMaster: string | null;
  readonly clock: Clock;
  readonly timer: Timer;
  /** The storage of the keys of the test player wallets (`demo.md` *Wallets*). */
  readonly storage: Storage;
  /** The WebSocket source. A test passes fake sockets. The default is the WebSocket of the browser. */
  readonly connect?: Connect;
  /** The HTTP source of the relay. A test passes a fake. The default is the `fetch` of the browser. */
  readonly fetch?: Fetch;
  /** Loads the page again after a clear of the keys. The default reloads the browser page. */
  readonly reload?: () => void;
}

/**
 * The time with no console message after which the maintainer state is lost contact (`demo.md`
 * *Maintainer status*). It counts from the last console message or from the open of the console channel.
 */
const CONTACT_MS = 10_000;
/** The interval at which the chain time of the snapshot moves with the browser clock (`architecture.md` *Browser countdown*). */
const CHAIN_TIME_STEP_MS = 1_000;

const MS_PER_SECOND = 1_000;

const browserFetch: Fetch = (url, init) => fetch(url, init);

const reloadPage = (): void => {
  window.location.reload();
};

/** The keys of the storage. With no keys, the console creates 5 new test player wallets. */
const keysOf = (storage: Storage): TestKeys | 'unreadable' => {
  const loaded = loadTestKeys(storage);

  return loaded === null ? createTestKeys(storage) : loaded;
};

// WIP not final: docs/specs/demo.md Error texts, tracked in M4 — the spec has no row for a build with no lobby address or no jetton master address
type BuildValueMissing = Extract<ConsoleRefusal, { readonly code: 'R3' }>;

/** The address of a build variable, or the refusal `R3 BuildValueMissing` when the build has none. */
const buildAddress = (address: string | null, variable: string): Address | BuildValueMissing =>
  address === null ? { ok: false, code: 'R3', name: 'BuildValueMissing', value: variable } : Address.parse(address);
// WIP end: docs/specs/demo.md Error texts

/**
 * Starts the chain connection of testnet mode (`demo.md` *Chain connection*). It opens the console
 * channel at once and one table channel for each lobby table of the console messages. It reads each
 * value from these channels, and gives the snapshot in the shape of simulated mode. It has no test
 * controls (`demo.md` *Test controls*).
 *
 * @param options - The backend URL, the browser clock and timer, the storage of the keys and an optional WebSocket source.
 */
export const createTestnetChain = async (options: TestnetOptions): Promise<ChainConnection> => {
  const { backendUrl, lobby, jettonMaster, clock, timer, storage, connect = browserConnect, fetch: send = browserFetch, reload = reloadPage } = options;
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  const keys = keysOf(storage);
  const testWallets = keys === 'unreadable' ? [] : keys.wallets;
  const opens = createOpenTracker();
  let state: TestnetState = {
    wallets: testWallets.map(({ name, address }) => ({ name, address: address.toRawString() })),
    consoleVersion: null,
    console: null,
    noConsoleMessage: false,
    tables: new Map(),
  };
  // The offset of the chain from the browser clock, from the block time of the last message, in ms.
  // `null` before the first message. The chain time of the snapshot never moves back.
  let offset: number | null = null;
  let chainMs = 0;
  const chainNow = (): number => {
    chainMs = offset === null ? chainMs : Math.max(chainMs, clock.now() + offset);

    return chainMs;
  };
  const observe = (blockTime: number): void => {
    offset = blockTime - clock.now();
  };
  let current = testnetSnapshot(state, chainNow(), opens);

  // Each publish first gives C8 OpenNoReply to each open whose expiry time passed.
  const publish = (): void => {
    const now = chainNow();
    opens.expire(Math.floor(now / MS_PER_SECOND));
    current = testnetSnapshot(state, now, opens);
    listeners.forEach((listener) => listener(current));
  };

  const update = (next: TestnetState): void => {
    state = next;
    publish();
  };

  // A one-shot timer of the 10 s rule. Each console message, each connect attempt and each open of the console channel start it again.
  let stopContact: (() => void) | null = null;
  const restartContact = (): void => {
    if (stopContact !== null) {
      stopContact();
    }
    const stop = timer.every(CONTACT_MS, () => {
      stop();
      stopContact = null;
      update({ ...state, noConsoleMessage: true });
    });
    stopContact = stop;
  };

  const updateTable = (table: string, change: Partial<TableChannelState>): void => {
    const channel = state.tables.get(table);
    if (channel !== undefined) {
      update({ ...state, tables: new Map([...state.tables, [table, { ...channel, ...change }]]) });
    }
  };

  const openTable = (table: string): void => {
    openTableChannel({
      backendUrl,
      connect,
      timer,
      table,
      onHello: (backendVersion) => updateTable(table, { backendVersion }),
      onState: (message: StateMessage) => {
        observe(message.blockTime);
        updateTable(table, { state: message });
      },
    });
  };

  const onConsole = (message: ConsoleMessage): void => {
    observe(message.blockTime);
    restartContact();
    const tables = message.tables.map((address) => Address.parse(address).toRawString());
    const added = tables.filter((table) => !state.tables.has(table));
    const channels = new Map(
      tables.map((table): [string, TableChannelState] => [table, state.tables.get(table) ?? { backendVersion: null, state: null }]),
    );
    opens.read(message.openResults);
    update({ ...state, console: message, noConsoleMessage: false, tables: channels });
    added.forEach(openTable);
  };

  openConsoleChannel({
    backendUrl,
    // WIP not final: docs/specs/demo.md Maintainer status, tracked in M4 — the state connecting before the first console message is not a state of the spec
    // Each connect attempt starts the 10 s again, so a backend that never answers gives lost contact.
    connect: (url) => {
      restartContact();

      return connect(url);
    },
    // WIP end: docs/specs/demo.md Maintainer status
    timer,
    addresses: state.wallets.map(({ address }) => address),
    onHello: (consoleVersion) => update({ ...state, consoleVersion }),
    onConsole,
    onOpen: restartContact,
  });

  timer.every(CHAIN_TIME_STEP_MS, publish);

  const sender = createWalletSender({ wallets: testWallets, clock, relay: createRelay(backendUrl, send), lastConsole: () => state.console });

  // The checks of each action of a player wallet before its send: first the version check (`demo.md`
  // *Version mismatch*, `versioning.md` *Checks of the web client*): the backend of the channels and
  // then the table. Then the round id of the screen of a Shoot or a Pass against the round id of the
  // last state (`demo.md` *Reactions*, kind 3). The sender then checks the wallet TON.
  const sendAction = async (player: string, table: string, build: BuildOutgoing, shownRound?: bigint): Promise<PlayerResult> => {
    const consoleVersion = majorMinor(CLIENT_VERSION);
    const backendVersion = mismatchedBackend(state, table);
    if (backendVersion !== null) {
      // WIP not final: docs/specs/demo.md Error texts, tracked in M4 — the spec has no row for a backend of a different MAJOR.MINOR
      return { ok: false, code: '-1', name: 'BackendVersionMismatch', backendVersion: majorMinor(backendVersion), consoleVersion };
      // WIP end: docs/specs/demo.md Error texts
    }
    const tableVersion = outOfDateVersion(state, table);
    if (tableVersion !== null) {
      return { ok: false, code: '-1', name: 'VersionMismatch', tableVersion, consoleVersion };
    }
    const { roundId } = tableViewOf(state, table, '');
    if (shownRound !== undefined && shownRound !== roundId) {
      return { ok: false, code: 'C6', name: 'StaleScreen', shown: shownRound, round: roundId };
    }

    return sender(player, build);
  };

  const testKeys: TestKeysControl = {
    unreadable: keys === 'unreadable',
    exportText: () => (keys === 'unreadable' ? null : exportTestKeys(keys)),
    clear: () => {
      clearTestKeys(storage);
      reload();
    },
  };

  return {
    snapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    deposit: async (player, table, amount) => {
      const master = buildAddress(jettonMaster, 'VITE_STDG_JETTON_MASTER_ADDRESS');

      return master instanceof Address ? sendAction(player, table, depositMessage(table, amount, master)) : master;
    },
    withdraw: (player, table, amount) => sendAction(player, table, tableMessages.withdraw(table, amount)),
    join: (player, table) => sendAction(player, table, tableMessages.join(table)),
    leave: (player, table) => sendAction(player, table, tableMessages.leave(table)),
    shoot: (player, table, bet, choice, shownRound) => sendAction(player, table, tableMessages.shoot(table, bet, choice), shownRound),
    pass: (player, table, shownRound) => sendAction(player, table, tableMessages.pass(table), shownRound),
    // The query id is the time of the open in ms, so an open after a reload of the console never reuses one.
    openTable: async (opener, params) => {
      const lobbyAddress = buildAddress(lobby, 'VITE_STDG_LOBBY_ADDRESS');
      if (!(lobbyAddress instanceof Address)) {
        return lobbyAddress;
      }
      const queryId = BigInt(clock.now());
      const sent = await sender(opener, openMessage(lobbyAddress, queryId, params));
      if (!sent.ok) {
        return sent;
      }
      const settled = opens.add({ queryId, opener, params });
      publish();

      return settled;
    },
    testControls: null,
    testKeys,
  };
};
