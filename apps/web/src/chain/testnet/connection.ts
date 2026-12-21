import { Address } from '@ton/core';
import type { ConsoleMessage, StateMessage } from '@stdg/backend-api';
import { CLIENT_VERSION } from '../../version';
import type { Clock, Timer } from '../clock';
import { PLAYER_NAMES } from '../players';
import type { ChainConnection, ChainSnapshot, PlayerResult } from '../types';
import { browserConnect } from './channel';
import type { Connect } from './channel';
import { openConsoleChannel } from './console-channel';
import { majorMinor, mismatchedBackend, outOfDateVersion, testnetSnapshot } from './snapshot';
import type { TableChannelState, TestnetState, TestnetWallet } from './snapshot';
import { openTableChannel } from './table-channel';

export interface TestnetOptions {
  readonly backendUrl: string;
  readonly clock: Clock;
  readonly timer: Timer;
  readonly storage: Storage;
  /** The WebSocket source. A test passes fake sockets. The default is the WebSocket of the browser. */
  readonly connect?: Connect;
}

/** The time with no console message after which the maintainer state is lost contact (`demo.md` *Maintainer status*). */
const CONTACT_MS = 10_000;
/** The interval of the check of the 10 s rule. */
const CONTACT_CHECK_MS = 1_000;

const ADDRESS_BYTES = 32;

// WIP not final: docs/specs/demo.md Wallets, tracked in M4 — random addresses in memory with no key, not v5r1 wallets with keys in localStorage
const placeholderWallets = (): readonly TestnetWallet[] =>
  PLAYER_NAMES.map((name) => ({
    name,
    address: new Address(0, Buffer.from(crypto.getRandomValues(new Uint8Array(ADDRESS_BYTES)))).toRawString(),
  }));
// WIP end: docs/specs/demo.md Wallets

/**
 * Starts the chain connection of testnet mode (`demo.md` *Chain connection*). It opens the console
 * channel at once and one table channel for each lobby table of the console messages. It reads each
 * value from these channels, and gives the snapshot in the shape of simulated mode. It has no test
 * controls (`demo.md` *Test controls*).
 *
 * @param options - The backend URL, the browser clock and timer, the storage of the keys and an optional WebSocket source.
 */
export const createTestnetChain = async (options: TestnetOptions): Promise<ChainConnection> => {
  const { backendUrl, clock, timer, connect = browserConnect } = options;
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  let state: TestnetState = {
    wallets: placeholderWallets(),
    consoleVersion: null,
    console: null,
    noConsoleMessage: false,
    tables: new Map(),
  };
  let current = testnetSnapshot(state);
  let lastConsoleAt = clock.now();

  const update = (next: TestnetState): void => {
    state = next;
    current = testnetSnapshot(state);
    listeners.forEach((listener) => listener(current));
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
      onState: (message: StateMessage) => updateTable(table, { state: message }),
    });
  };

  const onConsole = (message: ConsoleMessage): void => {
    lastConsoleAt = clock.now();
    const tables = message.tables.map((address) => Address.parse(address).toRawString());
    const added = tables.filter((table) => !state.tables.has(table));
    const channels = new Map(
      tables.map((table): [string, TableChannelState] => [table, state.tables.get(table) ?? { backendVersion: null, state: null }]),
    );
    update({ ...state, console: message, noConsoleMessage: false, tables: channels });
    added.forEach(openTable);
  };

  openConsoleChannel({
    backendUrl,
    connect,
    timer,
    addresses: state.wallets.map(({ address }) => address),
    onHello: (consoleVersion) => update({ ...state, consoleVersion }),
    onConsole,
  });

  timer.every(CONTACT_CHECK_MS, () => {
    if (!state.noConsoleMessage && clock.now() - lastConsoleAt >= CONTACT_MS) {
      update({ ...state, noConsoleMessage: true });
    }
  });

  // The version check of each action of a player wallet (`demo.md` *Version mismatch*, `versioning.md`
  // *Checks of the web client*): first the backend of the channels, then the table.
  const send = async (table: string): Promise<PlayerResult> => {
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
    // WIP not final: docs/specs/demo.md Chain connection, tracked in M4 — testnet mode signs and relays no message yet
    throw new Error('Testnet mode sends no message yet');
    // WIP end: docs/specs/demo.md Chain connection
  };

  return {
    snapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    deposit: (_player, table) => send(table),
    withdraw: (_player, table) => send(table),
    join: (_player, table) => send(table),
    leave: (_player, table) => send(table),
    shoot: (_player, table) => send(table),
    pass: (_player, table) => send(table),
    // WIP not final: docs/specs/demo.md Chain connection, tracked in M4 — testnet mode sends no open yet
    openTable: () => Promise.reject(new Error('Testnet mode sends no open yet')),
    // WIP end: docs/specs/demo.md Chain connection
    testControls: null,
  };
};
