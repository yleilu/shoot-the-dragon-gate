import type { Choice, MaintainerState } from '../game/types';

export type { Choice, MaintainerState };

export type Mode = 'simulated' | 'testnet';

export type Outcome = 'adjacent' | 'win' | 'lose' | 'post' | 'sameRank' | 'pass' | 'timeout' | 'leave';

/** A message that a contract refused, with its exit code and the name of that code. */
export interface RefusedResult {
  readonly ok: false;
  readonly exitCode: number;
  readonly name: string;
}

/**
 * The result of a message that the chain connection sent: accepted, or refused by a contract with its
 * exit code. In testnet mode, an accepted message holds the hash that the relay returned.
 */
export type ActionResult = { readonly ok: true; readonly hash?: string } | RefusedResult;

/**
 * A console refusal of the chain connection (demo.md *Reactions*: *Console refusals*, kinds 2 and
 * 3, and *Version mismatch*). The chain connection sends no message for it.
 */
export type ConsoleRefusal =
  | {
      readonly ok: false;
      readonly code: '-1';
      readonly name: 'VersionMismatch';
      /** The MAJOR.MINOR of the table. */
      readonly tableVersion: string;
      /** The MAJOR.MINOR of the console build. */
      readonly consoleVersion: string;
    }
  | {
      readonly ok: false;
      readonly code: '-1';
      readonly name: 'BackendVersionMismatch';
      /** The MAJOR.MINOR of the backend. */
      readonly backendVersion: string;
      /** The MAJOR.MINOR of the console build. */
      readonly consoleVersion: string;
    }
  | {
      readonly ok: false;
      readonly code: 'C5';
      readonly name: 'WalletTonLow';
      /** The TON balance of the player wallet. */
      readonly ton: bigint;
      /** The TON that the console adds to the message. */
      readonly messageTon: bigint;
      /**
       * Testnet mode only: the address of the player wallet, testnet and non-bounceable. The fix text
       * names it, because testnet mode has no faucet (demo.md *Error texts*).
       */
      readonly address?: string;
    }
  | {
      readonly ok: false;
      readonly code: 'R1';
      readonly name: 'RelayRefused';
      /** The reason of the relay: the `error` of its answer. */
      readonly error: string;
    }
  | { readonly ok: false; readonly code: 'R2'; readonly name: 'BackendUnreachable' }
  | {
      readonly ok: false;
      readonly code: 'R3';
      readonly name: 'MessageExpired';
      /** The expiry time of the message, in Unix seconds (demo.md *Reactions*, **Results of an accepted message in testnet mode**). */
      readonly expiry: number;
    }
  | {
      readonly ok: false;
      readonly code: 'C6';
      readonly name: 'StaleScreen';
      /** The round id of the turn screen. */
      readonly shown: bigint;
      /** The current round id of the table. */
      readonly round: bigint;
    };

/** The result of an action of a player wallet: an `ActionResult`, or a console refusal. */
export type PlayerResult = ActionResult | ConsoleRefusal;

export interface PlayerView {
  readonly name: string;
  readonly address: string;
  /** `null` in testnet mode until the console read the balance (demo.md *Page layout*, area 4). */
  readonly ton: bigint | null;
  /** `null` in testnet mode until the console read the balance (demo.md *Page layout*, area 4). */
  readonly dgs: bigint | null;
}

export interface MaintainerStatus {
  readonly address: string;
  readonly ton: bigint;
  readonly timeoutsSent: number;
  readonly state: MaintainerState;
}

export interface SeatView {
  readonly seatKey: number;
  readonly player: string;
  readonly paid: boolean;
  readonly pendingSkip: boolean;
  readonly timeoutCount: number;
}

export interface TurnView {
  readonly seatKey: number;
  readonly player: string;
  readonly gate1: number;
  readonly gate2: number;
  readonly deadline: number;
}

/** The parts of each round history entry. `seq` counts the entries of a table from 1, in the `lt` order of their events. */
interface HistoryBase {
  readonly seq: number;
  readonly player: string;
}

/** An ended round, from `RoundStarted` and `RoundEnded`. */
export interface RoundEntry extends HistoryBase {
  readonly kind: 'round';
  readonly roundId: bigint;
  readonly gate1: number;
  readonly gate2: number;
  readonly hitCard: number | null;
  readonly choice: Choice | null;
  readonly bet: bigint;
  readonly outcome: Outcome;
  readonly amount: bigint;
  readonly seatRemoved: boolean;
}

/** A skipped turn, from `TurnSkipped`. */
export interface SkipEntry extends HistoryBase {
  readonly kind: 'skip';
}

/** A seat removal by the table, from `SeatRemoved` with the reason ShortTurn or Timeout. */
export interface RemovalEntry extends HistoryBase {
  readonly kind: 'removal';
  readonly reason: 'shortTurn' | 'timeout';
}

/** One entry of the round history (`demo.md` *Round area*). */
export type HistoryEntry = RoundEntry | SkipEntry | RemovalEntry;

export interface TableConfigView {
  readonly blind: bigint;
  readonly turnTime: number;
  readonly deckCount: number;
  readonly minPlayers: number;
  readonly maxSeats: number;
  readonly version: string;
}

/** The last Timeout of a table. `null` in `TableView` means "none". */
export interface LastTimeout {
  readonly roundId: bigint;
  readonly state: 'sent' | 'confirmed';
}

/** The table channel of a table in testnet mode (demo.md *Terms*, **Table channel**). */
export interface ChannelState {
  /** True while the WebSocket of the table is open. */
  readonly live: boolean;
  /** The time of the last state message, in Unix seconds. `null` before the first message. */
  readonly lastUpdate: number | null;
  /**
   * True while `live` is true, from the change of the page to idle until the first message after the
   * next change to active (`architecture.md`, *Idle connections*). Simulated mode: always false.
   */
  readonly paused: boolean;
}

/** The kind of a predicted message. */
export type PredictedKind = 'timeout' | 'pass' | 'leave';

/** A predicted message of the prediction field (demo.md *Predictions*). */
export interface PredictedMessageView {
  readonly kind: PredictedKind;
  readonly hash: string;
  readonly roundId: bigint;
  /** The player name, or the raw address of an unknown player (as `SeatView.player`). */
  readonly player: string;
  /** The send time of the message, in Unix seconds. */
  readonly sentAt: number;
  /** True when the message ends a round, as the state message gives it. */
  readonly endsRound: boolean;
}

/** The predicted copy of a state message. Its turn has no gate cards and no deadline. */
export interface PredictionView {
  readonly seats: readonly SeatView[];
  /** Key: the raw player address, as `TableView.balances`. */
  readonly balances: ReadonlyMap<string, bigint>;
  readonly pot: bigint;
  readonly turn: { readonly seatKey: number; readonly player: string } | null;
  /** Oldest first, as the state message gives them. */
  readonly messages: readonly PredictedMessageView[];
}

export type RollbackReason = 'differs' | 'exitCode' | 'roundChanged' | 'messageExpired' | 'timeoutFailing';

/** A predicted message that the backend rolled back (demo.md *Predictions*). */
export interface RollbackView {
  readonly hash: string;
  readonly kind: PredictedKind;
  readonly roundId: bigint;
  readonly player: string;
  readonly reason: RollbackReason;
  /** The exit code for the reason `exitCode`, else `null`. */
  readonly exitCode: number | null;
  /**
   * The count of the removal of this rollback among each removal that the console kept for the table, confirmed removals
   * included, from 1, in the order the console read them. So the orders of the rollbacks can have gaps.
   */
  readonly order: number;
  /** The `seq` of the newest history entry when the console read the rollback. 0 for an empty history. */
  readonly afterSeq: number;
  /** True for a rollback of the first state message of the table. */
  readonly initial: boolean;
}

export interface TableView {
  readonly address: string;
  readonly isTestTable: boolean;
  readonly label: string;
  /**
   * `'reading'` in testnet mode until the console read a state message of the table, also while each read fails.
   * Otherwise `'ready'` (demo.md *Page layout*, area 1).
   */
  readonly read: 'reading' | 'ready';
  /** False when `get_version()` gives 0.0.0: the table holds no config yet (`demo.md` *Table not ready*). */
  readonly ready: boolean;
  /** `null` while the table is not ready. */
  readonly config: TableConfigView | null;
  /** True when the MAJOR.MINOR of the table equals the console build. Always true for a table that is not ready. */
  readonly compatible: boolean;
  readonly seats: readonly SeatView[];
  /** Key: the raw player address. */
  readonly balances: ReadonlyMap<string, bigint>;
  readonly pot: bigint;
  readonly potNumber: number;
  readonly lastPotChange: bigint | null;
  readonly roundId: bigint;
  readonly turn: TurnView | null;
  /** The prediction of the state message, or `null` when it holds none. Always `null` in simulated mode. */
  readonly prediction: PredictionView | null;
  /** The rollbacks that the console read, newest first. Always empty in simulated mode. */
  readonly rollbacks: readonly RollbackView[];
  /** Newest first. */
  readonly history: readonly HistoryEntry[];
  /** The players with a skip mark, from the events (`demo.md` *Skip mark*). */
  readonly skipMarks: ReadonlySet<string>;
  readonly shoeCopy: readonly number[];
  readonly cardsLeft: number;
  readonly queueCopy: readonly number[];
  /** True when the first card of the queue copy is the filler (`demo.md` *Queue copy*). */
  readonly queueFiller: boolean;
  /** The result of the last `SetNextCards` to the table, or `null` before the first one. */
  readonly nextCardsResult: ActionResult | null;
  readonly lastTimeout: LastTimeout | null;
  /**
   * The state Timeout failing of the table, with the exit code of the last failed Timeout, or `null`.
   * Testnet mode only: the maintainer field of the state message gives it (demo.md *Maintainer status*).
   */
  readonly timeoutFailing: { readonly exitCode: number } | null;
  /**
   * True after the backend closed the WebSocket of the table with 4001, until the next connect gives
   * a state message (demo.md *Reactions*, **Table read failure**). Always false in simulated mode.
   */
  readonly readFailed: boolean;
  // WIP not final: docs/specs/demo.md Version mismatch, tracked in M5+ — the page of an out-of-date table shows the mismatch, not the table state
  /** The MAJOR.MINOR.PATCH of an out-of-date table, which has no config. `null` for each other table. Testnet mode only. */
  readonly outOfDateVersion: string | null;
  // WIP end: docs/specs/demo.md Version mismatch
}

/** A table view of a table that is ready: it holds its config. */
export interface ReadyTableView extends TableView {
  readonly ready: true;
  readonly config: TableConfigView;
}

export interface TableParamsInput {
  readonly blind: bigint;
  readonly turnTime: number;
  readonly deckCount: number;
  readonly minPlayers: number;
  readonly maxSeats: number;
}

/**
 * The result of a sent open: the table of a `TableOpened` event, the exit code of a
 * `TableOpenRefused` or a `TableDeployBounced`, or `C8 OpenNoReply` when no result came before the
 * expiry time of the open, or `R3 MessageExpired` when no lobby transaction came before 10 s after the expiry time of its
 * message (demo.md *Open a table form*). `expiry` is that time, in Unix seconds.
 */
export type OpenTableResult =
  | { readonly ok: true; readonly table: string }
  | { readonly ok: false; readonly exitCode: number; readonly name: string }
  | { readonly ok: false; readonly exitCode: null; readonly name: 'TableDeployBounced' }
  | { readonly ok: false; readonly code: 'C8'; readonly name: 'OpenNoReply'; readonly expiry: number }
  | { readonly ok: false; readonly code: 'R3'; readonly name: 'MessageExpired'; readonly expiry: number };

/** A sent open with its result. The open log gets it when the result is known. */
export interface OpenLogEntry {
  readonly queryId: bigint;
  readonly opener: string;
  readonly params: TableParamsInput;
  readonly result: OpenTableResult;
}

/**
 * The last open of the console while it waits for its result. `openedAt` is the block time of the
 * lobby transaction of the open, or `null` before it. `expiresAt` is `openedAt` plus the open bounce window, or 10 s after the
 * expiry time of the message of the open when `openedAt` is `null`, in Unix seconds.
 */
export interface PendingOpen {
  readonly queryId: bigint;
  readonly openedAt: number | null;
  readonly expiresAt: number;
}

export interface ChainSnapshot {
  readonly mode: Mode;
  readonly chainTime: number;
  readonly timeOffset: number;
  readonly players: readonly PlayerView[];
  readonly maintainer: MaintainerStatus;
  readonly tables: readonly TableView[];
  readonly openLog: readonly OpenLogEntry[];
  /** The last open while it waits for its result, or `null`. */
  readonly pendingOpen: PendingOpen | null;
  /** Testnet mode: true until the first console message, which gives the seqnos and the fee prices of the sends. */
  readonly connecting: boolean;
  /**
   * Testnet mode: the state of the console channel, or `null` before its first console message and
   * its first close. Simulated mode: `null`.
   */
  readonly consoleChannel: ChannelState | null;
  /**
   * Testnet mode: the state of the channel of each table, by raw table address. A table has an entry
   * after its first state message or its first close. Simulated mode: an empty map.
   */
  readonly tableChannels: ReadonlyMap<string, ChannelState>;
}

export interface TestControls {
  /** Sends `SetNextCards` with the card `values` as they are, with no filler. */
  readonly setNextCards: (table: string, values: readonly number[]) => Promise<ActionResult>;
  /** The Send of the next cards control: the cards of the `ranks`, with the filler during a waiting turn. */
  readonly sendNextCards: (table: string, ranks: readonly number[]) => Promise<ActionResult>;
  readonly moveChainTime: (seconds: number) => Promise<void>;
  readonly faucetTon: (player: string) => Promise<ActionResult>;
  readonly faucetDgs: (player: string) => Promise<ActionResult>;
  readonly faucetMaintainer: () => Promise<ActionResult>;
}

/** The test keys of testnet mode (`demo.md` *Wallets*): the report of unreadable keys, the export and the clear. */
export interface TestKeysControl {
  /** True when `localStorage` holds keys of a format that the console cannot read. The console then has no wallets. */
  readonly unreadable: boolean;
  /** The export of the keys as JSON, or `null` when the keys are unreadable. */
  readonly exportText: () => string | null;
  /** Removes the keys from `localStorage` and loads the console again, which then creates 5 new wallets. */
  readonly clear: () => void;
}

export interface ChainConnection {
  readonly snapshot: () => ChainSnapshot;
  readonly subscribe: (listener: (snapshot: ChainSnapshot) => void) => () => void;
  readonly deposit: (player: string, table: string, amount: bigint) => Promise<PlayerResult>;
  readonly withdraw: (player: string, table: string, amount: bigint) => Promise<PlayerResult>;
  readonly join: (player: string, table: string) => Promise<PlayerResult>;
  readonly leave: (player: string, table: string) => Promise<PlayerResult>;
  /**
   * `choice` is `null` when the gate ranks differ. `shownRound` is the round id of the turn screen
   * of the on-turn card. A send with no round id has none (demo.md *Console refusals*, kind 3).
   */
  readonly shoot: (player: string, table: string, bet: bigint, choice: Choice | null, shownRound?: bigint) => Promise<PlayerResult>;
  /** `shownRound` as for `shoot`. */
  readonly pass: (player: string, table: string, shownRound?: bigint) => Promise<PlayerResult>;
  /**
   * Gives the log entry of the sent open when its result is known, or the console refusal of an open
   * that it did not send. An open with no result settles at its expiry time with `C8 OpenNoReply`.
   */
  readonly openTable: (opener: string, params: TableParamsInput) => Promise<OpenLogEntry | ConsoleRefusal>;
  /**
   * Gives the final result of an action of a player wallet on `table`. In testnet mode, the relay
   * accepts a message before the chain applies it. So an accepted message waits for a state message
   * with an event or a refused transaction of its relay hash, or for its expiry time, which gives
   * `R3 MessageExpired` (demo.md *Reactions*). Each other result settles as it is.
   */
  readonly settle: (table: string, result: PlayerResult) => Promise<PlayerResult>;
  readonly testControls: TestControls | null;
  /** The chain name of the status bar: `local sandbox` in the local demo, else `null` (demo.md *Status bar*). */
  readonly chainName: string | null;
  /** Testnet mode only. */
  readonly testKeys: TestKeysControl | null;
}
