import type { Choice, MaintainerState } from '../game/types';

export type { Choice, MaintainerState };

export type Mode = 'simulated' | 'testnet';

export type Outcome = 'adjacent' | 'win' | 'lose' | 'post' | 'sameRank' | 'pass' | 'timeout' | 'leave';

export type ActionResult = { readonly ok: true } | { readonly ok: false; readonly exitCode: number; readonly name: string };

export interface PlayerView {
  readonly name: string;
  readonly address: string;
  readonly ton: bigint;
  readonly dgs: bigint;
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

export interface TableView {
  readonly address: string;
  readonly isTestTable: boolean;
  readonly label: string;
  readonly config: TableConfigView;
  readonly compatible: boolean;
  readonly seats: readonly SeatView[];
  /** Key: the raw player address. */
  readonly balances: ReadonlyMap<string, bigint>;
  readonly pot: bigint;
  readonly potNumber: number;
  readonly lastPotChange: bigint | null;
  readonly roundId: bigint;
  readonly turn: TurnView | null;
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
}

export interface TableParamsInput {
  readonly blind: bigint;
  readonly turnTime: number;
  readonly deckCount: number;
  readonly minPlayers: number;
  readonly maxSeats: number;
}

export interface OpenLogEntry {
  readonly queryId: bigint;
  readonly opener: string;
  readonly params: TableParamsInput;
  readonly result: { readonly ok: true; readonly table: string } | { readonly ok: false; readonly exitCode: number; readonly name: string };
}

export interface ChainSnapshot {
  readonly mode: Mode;
  readonly chainTime: number;
  readonly timeOffset: number;
  readonly players: readonly PlayerView[];
  readonly maintainer: MaintainerStatus;
  readonly tables: readonly TableView[];
  readonly openLog: readonly OpenLogEntry[];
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

export interface ChainConnection {
  readonly snapshot: () => ChainSnapshot;
  readonly subscribe: (listener: (snapshot: ChainSnapshot) => void) => () => void;
  readonly deposit: (player: string, table: string, amount: bigint) => Promise<ActionResult>;
  readonly withdraw: (player: string, table: string, amount: bigint) => Promise<ActionResult>;
  readonly join: (player: string, table: string) => Promise<ActionResult>;
  readonly leave: (player: string, table: string) => Promise<ActionResult>;
  /** `choice` is `null` when the gate ranks differ. */
  readonly shoot: (player: string, table: string, bet: bigint, choice: Choice | null) => Promise<ActionResult>;
  readonly pass: (player: string, table: string) => Promise<ActionResult>;
  readonly openTable: (opener: string, params: TableParamsInput) => Promise<OpenLogEntry>;
  readonly testControls: TestControls | null;
}
