import { Address } from '@ton/core';
import type { ConsoleMessage, StateMessage } from '@stdg/backend-api';
import { CLIENT_VERSION, majorMinor } from '../../version';
import type { Clock, Timer } from '../clock';
import { createActivityMonitor } from './activity';
import type { ActivityMonitor } from './activity';
import type { ChainConnection, ChainSnapshot, PlayerResult, TestKeysControl } from '../types';
import { browserConnect } from './channel';
import type { Connect } from './channel';
import { openConsoleChannel } from './console-channel';
import { clearTestKeys, createTestKeys, exportTestKeys, loadTestKeys, storeFixedTestKeys } from './keys';
import type { TestKeys } from './keys';
import { createOpenTracker } from './opens';
import { createOutcomes } from './outcomes';
import { createRelay } from './relay-client';
import type { Fetch } from './relay-client';
import { createPendingCards, createWalletSender, depositMessage, openMessage, tableMessages } from './sends';
import type { BuildOutgoing } from './sends';
import { withNewEvents, withRefusals, withRemovedPredictions } from './recent';
import { channelAfterMessage, closedChannel, mismatchedBackend, NEW_TABLE_CHANNEL, outOfDateVersion, pausedChannel, tableViewOf, testnetSnapshot } from './snapshot';
import type { TableChannelState, TestnetState } from './snapshot';
import { openTableChannel } from './table-channel';

/** The values of the console build of the local demo (`demo.md` *Local demo*). */
export interface LocalDemo {
  /** The 5 secret keys of the fixed test keys as hex, in the order of the player names. */
  readonly fixedKeys: readonly string[];
}

/** The chain name of the status bar in the local demo (`demo.md` *Status bar*). */
export const LOCAL_CHAIN_NAME = 'local sandbox';

export interface TestnetOptions {
  readonly backendUrl: string;
  readonly clock: Clock;
  readonly timer: Timer;
  /** The storage of the keys of the test player wallets (`demo.md` *Wallets*). */
  readonly storage: Storage;
  /** The values of the local demo. Only the console build of the local demo has them. */
  readonly localDemo?: LocalDemo;
  /** The WebSocket source. A test passes fake sockets. The default is the WebSocket of the browser. */
  readonly connect?: Connect;
  /** The HTTP source of the relay. A test passes a fake. The default is the `fetch` of the browser. */
  readonly fetch?: Fetch;
  /** Loads the page again after a clear of the keys. The default reloads the browser page. */
  readonly reload?: () => void;
  /** The activity of the page for both channels. A test passes a fake. The default watches the browser `document`. */
  readonly activity?: ActivityMonitor;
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

/**
 * The keys of the storage. With no keys, the local demo writes the fixed test keys, and each other
 * console creates 5 new test player wallets.
 */
const keysOf = (storage: Storage, localDemo: LocalDemo | undefined): TestKeys | 'unreadable' => {
  const loaded = loadTestKeys(storage);
  if (loaded !== null) {
    return loaded;
  }

  return localDemo === undefined ? createTestKeys(storage) : storeFixedTestKeys(storage, localDemo.fixedKeys);
};

/** The close code of a table WebSocket after a failed read of the backend (`architecture.md`, *Backend messages*). */
const READ_FAILED_CODE = 4001;

/**
 * Starts the chain connection of testnet mode (`demo.md` *Chain connection*). It opens the console
 * channel at once and one table channel for each lobby table of the console messages. It reads each
 * value from these channels, also the addresses of GameLobby and of the jetton master, and gives the
 * snapshot in the shape of simulated mode. It has no test controls (`demo.md` *Test controls*).
 *
 * @param options - The backend URL, the browser clock and timer, the storage of the keys and an optional WebSocket source.
 */
export const createTestnetChain = async (options: TestnetOptions): Promise<ChainConnection> => {
  const { backendUrl, clock, timer, storage, localDemo, connect = browserConnect, fetch: send = browserFetch, reload = reloadPage } = options;
  const activity = options.activity ?? createActivityMonitor({ target: document, timer });
  const isIdle = (): boolean => activity.state() === 'idle';
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  const keys = keysOf(storage, localDemo);
  const testWallets = keys === 'unreadable' ? [] : keys.wallets;
  const opens = createOpenTracker();
  const outcomes = createOutcomes();
  // The card actions that wait for their end state, and the round of each accepted one by its relay hash.
  const pendingCards = createPendingCards();
  const cardRounds = new Map<string, { readonly table: string; readonly roundId: bigint }>();
  let state: TestnetState = {
    wallets: testWallets.map(({ name, address }) => ({ name, address: address.toRawString() })),
    consoleVersion: null,
    console: null,
    consoleChannel: null,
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

  // Each publish first gives C8 OpenNoReply to each open whose expiry time passed, and settles each
  // accepted message whose event, refused transaction or expiry time came.
  const publish = (): void => {
    const now = chainNow();
    opens.expire(Math.floor(now / MS_PER_SECOND), clock.now() / MS_PER_SECOND);
    outcomes.check(state, clock.now());
    current = testnetSnapshot(state, now, opens);
    listeners.forEach((listener) => listener(current));
  };

  const update = (next: TestnetState): void => {
    state = next;
    publish();
  };

  // The channels between their open and their close. A change to idle pauses only these.
  let consoleOpen = false;
  const openTables = new Set<string>();

  // A one-shot timer of the 10 s rule. Each console message, each connect attempt, each open of the
  // console channel and each change to active start it again. It does not run while the console
  // channel is paused (`demo.md` *Maintainer status*).
  let stopContact: (() => void) | null = null;
  const restartContact = (): void => {
    if (stopContact !== null) {
      stopContact();
      stopContact = null;
    }
    if (consoleOpen && isIdle()) {
      return;
    }
    const stop = timer.every(CONTACT_MS, () => {
      stop();
      stopContact = null;
      update({ ...state, noConsoleMessage: true });
    });
    stopContact = stop;
  };

  const updateTable = (table: string, change: (channel: TableChannelState) => Partial<TableChannelState>): void => {
    const channel = state.tables.get(table);
    if (channel !== undefined) {
      update({ ...state, tables: new Map([...state.tables, [table, { ...channel, ...change(channel) }]]) });
    }
  };

  // The `seq` of the newest history entry of a table before the state message, 0 for an empty history.
  const newestSeq = (table: string): number => tableViewOf(state, table, '').history[0]?.seq ?? 0;

  const openTable = (table: string): void => {
    openTableChannel({
      backendUrl,
      connect,
      timer,
      table,
      activity,
      onOpen: () => {
        openTables.add(table);
        if (isIdle()) {
          updateTable(table, ({ channel }) => ({ channel: pausedChannel(channel) }));
        }
      },
      onHello: (backendVersion) => updateTable(table, () => ({ backendVersion })),
      onState: (message: StateMessage) => {
        observe(message.blockTime);
        updateTable(table, ({ events, refusals, removed, state: before }) => ({
          state: message,
          events: withNewEvents(events, message.events),
          refusals: withRefusals(refusals, message.refused),
          removed: withRemovedPredictions(removed, message.removedPredictions, newestSeq(table), before === null),
          readFailed: false,
          channel: channelAfterMessage(message.blockTime, isIdle()),
        }));
      },
      onClose: (code) => {
        openTables.delete(table);
        updateTable(table, ({ readFailed, channel }) => ({
          readFailed: readFailed || code === READ_FAILED_CODE,
          channel: closedChannel(channel),
        }));
      },
    });
  };

  const onConsole = (message: ConsoleMessage): void => {
    observe(message.blockTime);
    restartContact();
    const tables = message.tables.map((address) => Address.parse(address).toRawString());
    const added = tables.filter((table) => !state.tables.has(table));
    const channels = new Map(
      tables.map((table): [string, TableChannelState] => [table, state.tables.get(table) ?? NEW_TABLE_CHANNEL]),
    );
    opens.read(message.openResults);
    update({ ...state, console: message, consoleChannel: channelAfterMessage(message.blockTime, isIdle()), noConsoleMessage: false, tables: channels });
    added.forEach(openTable);
  };

  openConsoleChannel({
    backendUrl,
    // Each connect attempt starts the 10 s again, so a backend that never answers gives lost contact.
    connect: (url) => {
      restartContact();

      return connect(url);
    },
    timer,
    addresses: state.wallets.map(({ address }) => address),
    onHello: (consoleVersion) => update({ ...state, consoleVersion }),
    onConsole,
    activity,
    onOpen: () => {
      consoleOpen = true;
      restartContact();
      if (isIdle()) {
        update({ ...state, consoleChannel: pausedChannel(state.consoleChannel) });
      }
    },
    // The backend closes the channel with 4001 when its first read fails (`architecture.md`, *Console
    // object*). A close before the first console message also gives lost contact at once. After a
    // console message, each other close leaves the state to the 10 s rule.
    onClose: (code) => {
      consoleOpen = false;
      const consoleChannel = closedChannel(state.consoleChannel);
      update({ ...state, consoleChannel, noConsoleMessage: state.noConsoleMessage || code === READ_FAILED_CODE || state.console === null });
    },
  });

  // A change to idle pauses each open channel and stops the 10 s. A change to active starts the 10 s
  // again and keeps the pause until the next message of each channel.
  activity.subscribe((activityState) => {
    if (activityState === 'active' || consoleOpen) {
      restartContact();
    }
    if (activityState !== 'idle') {
      return;
    }
    const tables = new Map(
      [...state.tables].map(([table, channel]): [string, TableChannelState] => [table, openTables.has(table) ? { ...channel, channel: pausedChannel(channel.channel) } : channel]),
    );
    update({ ...state, consoleChannel: consoleOpen ? pausedChannel(state.consoleChannel) : state.consoleChannel, tables });
  });

  timer.every(CHAIN_TIME_STEP_MS, publish);

  const sender = createWalletSender({ wallets: testWallets, clock, relay: createRelay(backendUrl, send, timer), lastConsole: () => state.console });

  // The checks of each action of a player wallet before its send: first the version check (`demo.md`
  // *Version mismatch*, `versioning.md` *Checks of the web client*): the backend of the channels and
  // then the table. Then the round id of the screen of a Shoot or a Pass against the round id of the
  // last state (`demo.md` *Reactions*, kind 3), and against the card action of the same table and round
  // that waits for its result. The sender then checks the wallet TON.
  const sendAction = async (player: string, table: string, build: BuildOutgoing, shownRound?: bigint): Promise<PlayerResult> => {
    const consoleVersion = majorMinor(CLIENT_VERSION);
    const backendVersion = mismatchedBackend(state, table);
    if (backendVersion !== null) {
      return { ok: false, code: '-1', name: 'BackendVersionMismatch', backendVersion: majorMinor(backendVersion), consoleVersion };
    }
    const tableVersion = outOfDateVersion(state, table);
    if (tableVersion !== null) {
      return { ok: false, code: '-1', name: 'VersionMismatch', tableVersion, consoleVersion };
    }
    const { roundId } = tableViewOf(state, table, '');
    if (shownRound !== undefined && (shownRound !== roundId || pendingCards.has(table, shownRound))) {
      return { ok: false, code: 'C6', name: 'StaleScreen', shown: shownRound, round: roundId };
    }
    if (shownRound !== undefined) {
      pendingCards.add(table, shownRound);
    }

    let sent: Awaited<ReturnType<typeof sender>>;
    try {
      sent = await sender(player, build);
    } catch (error) {
      // The sender throws for an unknown player or for a console with no console message.
      if (shownRound !== undefined) {
        pendingCards.remove(table, shownRound);
      }
      throw error;
    }
    if (!sent.ok) {
      if (shownRound !== undefined) {
        pendingCards.remove(table, shownRound);
      }

      return sent;
    }
    outcomes.accepted(sent.hash, sent.expiresAt);
    if (shownRound !== undefined) {
      cardRounds.set(sent.hash, { table, roundId: shownRound });
    }

    return { ok: true, hash: sent.hash };
  };

  // The addresses of GameLobby and of the jetton master come from the console message. A send waits
  // for the first console message: the open button is disabled until then (*Disabled controls*).
  const consoleAddress = (pick: (message: ConsoleMessage) => string): Address => {
    if (state.console === null) {
      throw new Error('The console has no console message yet, so it knows no contract address');
    }

    return Address.parse(pick(state.console));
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
    deposit: (player, table, amount) =>
      sendAction(player, table, depositMessage(table, amount, consoleAddress(({ jettonMaster }) => jettonMaster))),
    withdraw: (player, table, amount) => sendAction(player, table, tableMessages.withdraw(table, amount)),
    join: (player, table) => sendAction(player, table, tableMessages.join(table)),
    leave: (player, table) => sendAction(player, table, tableMessages.leave(table)),
    shoot: (player, table, bet, choice, shownRound) => sendAction(player, table, tableMessages.shoot(table, bet, choice), shownRound),
    pass: (player, table, shownRound) => sendAction(player, table, tableMessages.pass(table), shownRound),
    // The query id is the time of the open in ms, so an open after a reload of the console never reuses one.
    openTable: async (opener, params) => {
      const queryId = BigInt(clock.now());
      const sent = await sender(opener, openMessage(consoleAddress(({ lobby }) => lobby), queryId, params));
      if (!sent.ok) {
        return sent;
      }
      const settled = opens.add({ queryId, opener, params }, sent.expiresAt);
      publish();

      return settled;
    },
    settle: async (table, result) => {
      const settled = await outcomes.settle(table, result, state, clock.now());
      // The end state of a card action frees its table and round, also for a result with no hash.
      const hash = result.ok ? result.hash : undefined;
      const card = hash === undefined ? undefined : cardRounds.get(hash);
      if (hash !== undefined && card !== undefined) {
        cardRounds.delete(hash);
        pendingCards.remove(card.table, card.roundId);
      }

      return settled;
    },
    testControls: null,
    chainName: localDemo === undefined ? null : LOCAL_CHAIN_NAME,
    testKeys,
  };
};
