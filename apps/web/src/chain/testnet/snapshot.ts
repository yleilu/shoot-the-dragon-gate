import { Address } from '@ton/core';
import type { ConsoleMessage, MaintainerStatusMessage, StateMessage, TableEventMessage, TableVersionMessage, TurnMessage } from '@stdg/backend-api';
import { CLIENT_VERSION, majorMinor } from '../../version';
import type { PredictionView, RollbackView, ChainSnapshot, ChannelState, OpenLogEntry, PendingOpen, MaintainerState, MaintainerStatus, PlayerView, RefusedResult, TableConfigView, TableView, TurnView } from '../types';
import { historyOf } from './recent';
import type { KeptRemoval } from './recent';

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
  /** Each recent event of the state messages, in `lt` order (`architecture.md` *State message*). */
  readonly events: readonly TableEventMessage[];
  /** The refusal of each refused transaction of the state messages, by the hash of its message. */
  readonly refusals: ReadonlyMap<string, RefusedResult>;
  /** Each removed prediction of the state messages, oldest first (`demo.md` *Predictions*). */
  readonly removed: readonly KeptRemoval[];
  /** True after a close with 4001, until the next state message (`demo.md` *Reactions*, **Table read failure**). */
  readonly readFailed: boolean;
  /** The WebSocket state, or `null` before the first state message and the first close. */
  readonly channel: ChannelState | null;
}

/** The channel state of a table before its first message. */
export const NEW_TABLE_CHANNEL: TableChannelState = {
  backendVersion: null,
  state: null,
  events: [],
  refusals: new Map(),
  removed: [],
  readFailed: false,
  channel: null,
};

/** The state of the testnet chain connection, from the messages of its channels. */
export interface TestnetState {
  readonly wallets: readonly TestnetWallet[];
  /** The backend version of the hello of the console channel, or `null` before the first hello. */
  readonly consoleVersion: string | null;
  /** The last console message, or `null` before the first one. */
  readonly console: ConsoleMessage | null;
  /** The WebSocket state of the console channel, or `null` before the first console message and the first close. */
  readonly consoleChannel: ChannelState | null;
  /** True when the console got no console message for 10 s (`demo.md` *Maintainer status*). */
  readonly noConsoleMessage: boolean;
  /** The lobby tables of the last console message, by raw address, in the order of the list. */
  readonly tables: ReadonlyMap<string, TableChannelState>;
}

const MS_PER_SECOND = 1e3;

export const secondsOf = (ms: number): number => Math.floor(ms / MS_PER_SECOND);

/**
 * The channel state after a message with `blockTime` in ms. A message while the page is idle keeps
 * the channel paused. The first message after the change to active ends the pause.
 */
export const channelAfterMessage = (blockTime: number, idle: boolean): ChannelState => ({ live: true, lastUpdate: secondsOf(blockTime), paused: idle });

/** The channel state at an open or a change to idle while the WebSocket is open and the page is idle. */
export const pausedChannel = (channel: ChannelState | null): ChannelState => ({ live: true, lastUpdate: channel === null ? null : channel.lastUpdate, paused: true });

/** The channel state after a close. Offline wins over paused. */
export const closedChannel = (channel: ChannelState | null): ChannelState => ({ live: false, lastUpdate: channel === null ? null : channel.lastUpdate, paused: false });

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

/** The MAJOR.MINOR.PATCH text of the version of a state message. */
const versionText = ({ major, minor, patch }: TableVersionMessage): string => `${major}.${minor}.${patch}`;

// The config view of a state message: `null` while the table is not ready or out of date.
const configOf = ({ config, version }: StateMessage): TableConfigView | null =>
  config === null || version === null ? null : { ...config, blind: BigInt(config.blind), version: versionText(version) };

/**
 * The version of an out-of-date table, as MAJOR.MINOR, from its state message. `null` for each other table.
 *
 * @param state - The state of the connection.
 * @param table - The raw address of the table.
 */
export const outOfDateVersion = (state: TestnetState, table: string): string | null => {
  const channel = state.tables.get(table);
  const message = channel === undefined ? null : channel.state;
  if (message === null || message.tableStatus !== 'outOfDate' || message.version === null) {
    return null;
  }

  return majorMinor(versionText(message.version));
};

// The prediction view of a state message: `null` while it holds no prediction.
const predictionOf = (wallets: readonly TestnetWallet[], { prediction }: StateMessage): PredictionView | null =>
  prediction === null
    ? null
    : {
        seats: prediction.table.seats.map((seat) => ({ ...seat, player: nameOf(wallets, seat.player) })),
        balances: new Map(prediction.table.balances.map(({ player, balance }) => [rawOf(player), BigInt(balance)])),
        pot: BigInt(prediction.table.pot),
        turn: prediction.table.turn === null ? null : { seatKey: prediction.table.turn.seatKey, player: nameOf(wallets, prediction.table.turn.player) },
        messages: prediction.messages.map((message) => ({
          ...message,
          roundId: BigInt(message.roundId),
          player: nameOf(wallets, message.player),
          sentAt: secondsOf(message.sentAt),
        })),
      };

// The rollbacks of the kept removals, newest first. A confirmed removal gives none.
const rollbacksOf = (wallets: readonly TestnetWallet[], removed: readonly KeptRemoval[]): readonly RollbackView[] =>
  removed
    .flatMap(({ outcome, reason, kind, hash, roundId, player, exitCode, order, afterSeq, initial }): RollbackView[] =>
      outcome === 'rolledBack' && reason !== null
        ? [{ hash, kind, roundId: BigInt(roundId), player: nameOf(wallets, player), reason, exitCode, order, afterSeq, initial }]
        : [],
    )
    .reverse();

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
  const { events, readFailed, removed } = channel === undefined ? NEW_TABLE_CHANNEL : channel;

  const view: TableView = {
    address,
    isTestTable: false,
    label,
    read: message === null ? 'reading' : 'ready',
    ready: message !== null && message.tableStatus !== 'notReady',
    config: message === null ? null : configOf(message),
    compatible: message !== null && message.tableStatus !== 'outOfDate' && mismatchedBackend(state, address) === null,
    seats,
    balances: new Map(table === null ? [] : table.balances.map(({ player, balance }) => [rawOf(player), BigInt(balance)])),
    pot: table === null ? 0n : BigInt(table.pot),
    potNumber: 1,
    lastPotChange: null,
    roundId: table === null ? 0n : BigInt(table.roundId),
    turn: table === null ? null : turnOf(wallets, table.turn),
    prediction: message === null ? null : predictionOf(wallets, message),
    rollbacks: rollbacksOf(wallets, removed),
    history: [],
    skipMarks: new Set(seats.filter(({ pendingSkip }) => pendingSkip).map(({ player }) => player)),
    shoeCopy: [],
    cardsLeft: 0,
    queueCopy: [],
    queueFiller: false,
    nextCardsResult: null,
    lastTimeout: lastTimeout === null ? null : { roundId: BigInt(lastTimeout.roundId), state: lastTimeout.state },
    timeoutFailing: message === null ? null : message.maintainer.timeoutFailing,
    readFailed,
    // WIP not final: docs/specs/demo.md Version mismatch, tracked in M5+ — the page of an out-of-date table shows the mismatch, not the table state
    outOfDateVersion: message !== null && message.tableStatus === 'outOfDate' && message.version !== null ? versionText(message.version) : null,
    // WIP end: docs/specs/demo.md Version mismatch
  };

  return { ...view, history: historyOf(view, events, new Map(wallets.map(({ name, address: wallet }) => [wallet, name]))) };
};

const NO_MAINTAINER: Omit<MaintainerStatusMessage, 'state'> & { readonly state: MaintainerState } = {
  address: '',
  ton: '0',
  timeoutsSent: 0,
  lastTimeout: null,
  state: 'connecting',
};

/**
 * The maintainer status of the status bar. The console message gives it. With no console message
 * for 10 s, the state is lost contact (`demo.md` *Maintainer status*). Before the first console
 * message and before those 10 s, the state is connecting.
 *
 * @param state - The state of the connection.
 */
export const maintainerStatusOf = (state: TestnetState): MaintainerStatus => {
  const { address, ton, timeoutsSent, state: maintainerState } = state.console === null ? NO_MAINTAINER : state.console.maintainer;

  return {
    address: rawOf(address),
    ton: BigInt(ton),
    timeoutsSent,
    state: state.noConsoleMessage ? 'lost contact' : maintainerState,
  };
};

const playersOf = ({ wallets, console: message }: TestnetState): PlayerView[] =>
  wallets.map(({ name, address }) => {
    const data = message === null ? undefined : message.wallets.find((wallet) => rawOf(wallet.address) === address);

    return { name, address, ton: data === undefined ? null : BigInt(data.ton), dgs: data === undefined ? null : BigInt(data.dgs) };
  });

/**
 * The snapshot of testnet mode, in the shape of simulated mode. Testnet mode has no time offset of
 * the chain time control.
 *
 * @param state - The state of the connection.
 * @param chainMs - The chain time from the browser clock and its offset from the last block time, in ms.
 * @param opens - The open log and the pending open of the opens of the console.
 */
export const testnetSnapshot = (
  state: TestnetState,
  chainMs: number,
  opens: { readonly openLog: () => readonly OpenLogEntry[]; readonly pendingOpen: () => PendingOpen | null },
): ChainSnapshot => ({
  mode: 'testnet',
  chainTime: secondsOf(chainMs),
  timeOffset: 0,
  players: playersOf(state),
  maintainer: maintainerStatusOf(state),
  tables: [...state.tables.keys()].map((address, index) => tableViewOf(state, address, `Table #${index}`)),
  openLog: opens.openLog(),
  pendingOpen: opens.pendingOpen(),
  connecting: state.console === null,
  consoleChannel: state.consoleChannel,
  tableChannels: new Map([...state.tables].flatMap(([address, { channel }]): [string, ChannelState][] => (channel === null ? [] : [[address, channel]]))),
});
