import { Address } from '@ton/core';
import type { ConsoleMessage, MaintainerStatusMessage, StateMessage, TurnMessage } from '@stdg/backend-api';
import { CLIENT_VERSION } from '../../version';
import type { ChainSnapshot, MaintainerStatus, PlayerView, TableView, TurnView } from '../types';

/** One test player wallet: its player name and its raw address. */
export interface TestnetWallet {
  readonly name: string;
  readonly address: string;
}

/** The last messages of one table channel. */
export interface TableChannelState {
  /** The backend version of the hello of the last WebSocket, or `null` before the first hello. */
  readonly backendVersion: string | null;
  /** The last state message, or `null` before the first one. */
  readonly state: StateMessage | null;
}

/** The state of the testnet chain connection, from the messages of its channels. */
export interface TestnetState {
  readonly wallets: readonly TestnetWallet[];
  /** The backend version of the hello of the console channel, or `null` before the first hello. */
  readonly consoleVersion: string | null;
  /** The last console message, or `null` before the first one. */
  readonly console: ConsoleMessage | null;
  /** True when the console got no console message for 10 s (`demo.md` *Maintainer status*). */
  readonly noConsoleMessage: boolean;
  /** The lobby tables of the last console message, by raw address, in the order of the list. */
  readonly tables: ReadonlyMap<string, TableChannelState>;
}

const MS_PER_SECOND = 1e3;

const secondsOf = (ms: number): number => Math.floor(ms / MS_PER_SECOND);

/** The MAJOR.MINOR of a version. */
export const majorMinor = (version: string): string => version.split('.').slice(0, 2).join('.');

/**
 * The backend version that differs from the console in MAJOR.MINOR: of the console channel first,
 * then of the table channel. `null` when each known version has the MAJOR.MINOR of the console
 * (`versioning.md` *Checks of the web client*, step 1).
 *
 * @param state - The state of the connection.
 * @param table - The raw address of the table.
 */
export const mismatchedBackend = (state: TestnetState, table: string): string | null => {
  const channel = state.tables.get(table);
  const versions = [state.consoleVersion, channel === undefined ? null : channel.backendVersion];
  const mismatch = versions.find((version) => version !== null && majorMinor(version) !== majorMinor(CLIENT_VERSION));

  return mismatch === undefined || mismatch === null ? null : mismatch;
};

/** The raw form of an address of a backend message. A text that is no address stays as it is. */
const rawOf = (address: string): string => {
  try {
    return Address.parse(address).toRawString();
  } catch {
    return address;
  }
};

const nameOf = (wallets: readonly TestnetWallet[], address: string): string => {
  const raw = rawOf(address);
  const wallet = wallets.find((candidate) => candidate.address === raw);

  return wallet === undefined ? raw : wallet.name;
};

const turnOf = (wallets: readonly TestnetWallet[], turn: TurnMessage | null): TurnView | null =>
  turn === null ? null : { ...turn, player: nameOf(wallets, turn.player), deadline: secondsOf(turn.deadline) };

/**
 * The table view of one lobby table from the last state message of its channel (`demo.md` *Chain
 * connection*). A table with no state message yet is not ready.
 *
 * @param state - The state of the connection.
 * @param address - The raw address of the table.
 * @param label - The label of the table.
 */
export const tableViewOf = (state: TestnetState, address: string, label: string): TableView => {
  const channel = state.tables.get(address);
  const message = channel === undefined ? null : channel.state;
  const table = message === null ? null : message.table;
  const { wallets } = state;
  const seats = table === null ? [] : table.seats.map((seat) => ({ ...seat, player: nameOf(wallets, seat.player) }));
  const lastTimeout = message === null ? null : message.maintainer.lastTimeout;

  return {
    address,
    isTestTable: false,
    label,
    ready: message !== null && message.tableStatus !== 'notReady',
    // WIP not final: docs/specs/demo.md Chain connection, tracked in M4 — the state message holds no table config, so a testnet table view has none
    config: null,
    // WIP end: docs/specs/demo.md Chain connection
    compatible: message !== null && message.tableStatus !== 'outOfDate' && mismatchedBackend(state, address) === null,
    seats,
    balances: new Map(table === null ? [] : table.balances.map(({ player, balance }) => [rawOf(player), BigInt(balance)])),
    pot: table === null ? 0n : BigInt(table.pot),
    potNumber: 1,
    lastPotChange: null,
    roundId: table === null ? 0n : BigInt(table.roundId),
    turn: table === null ? null : turnOf(wallets, table.turn),
    history: [],
    skipMarks: new Set(seats.filter(({ pendingSkip }) => pendingSkip).map(({ player }) => player)),
    shoeCopy: [],
    cardsLeft: 0,
    queueCopy: [],
    queueFiller: false,
    nextCardsResult: null,
    lastTimeout: lastTimeout === null ? null : { roundId: BigInt(lastTimeout.roundId), state: lastTimeout.state },
    timeoutFailing: message === null ? null : message.maintainer.timeoutFailing,
  };
};

const NO_MAINTAINER: MaintainerStatusMessage = { address: '', ton: '0', timeoutsSent: 0, lastTimeout: null, state: 'lost contact' };

/**
 * The maintainer status of the status bar. The console message gives it. With no console message
 * for 10 s, or before the first one, the state is lost contact (`demo.md` *Maintainer status*).
 *
 * @param state - The state of the connection.
 */
export const maintainerStatusOf = (state: TestnetState): MaintainerStatus => {
  const { address, ton, timeoutsSent, state: maintainerState } = state.console === null ? NO_MAINTAINER : state.console.maintainer;

  return {
    address: rawOf(address),
    ton: BigInt(ton),
    timeoutsSent,
    state: state.noConsoleMessage || state.console === null ? 'lost contact' : maintainerState,
  };
};

const playersOf = ({ wallets, console: message }: TestnetState): PlayerView[] =>
  wallets.map(({ name, address }) => {
    const data = message === null ? undefined : message.wallets.find((wallet) => rawOf(wallet.address) === address);

    return { name, address, ton: data === undefined ? 0n : BigInt(data.ton), dgs: data === undefined ? 0n : BigInt(data.dgs) };
  });

// The block time of the newest message of each channel.
const blockTimeOf = (state: TestnetState): number => {
  const states = [...state.tables.values()].flatMap(({ state: message }) => (message === null ? [] : [message.blockTime]));

  return Math.max(state.console === null ? 0 : state.console.blockTime, ...states);
};

/**
 * The snapshot of testnet mode, in the shape of simulated mode. Testnet mode has no time offset.
 *
 * @param state - The state of the connection.
 */
export const testnetSnapshot = (state: TestnetState): ChainSnapshot => ({
  mode: 'testnet',
  chainTime: secondsOf(blockTimeOf(state)),
  timeOffset: 0,
  players: playersOf(state),
  maintainer: maintainerStatusOf(state),
  tables: [...state.tables.keys()].map((address, index) => tableViewOf(state, address, `Table #${index}`)),
  openLog: [],
  pendingOpen: null,
});
