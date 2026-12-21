// The messages and the requests of the backend API (architecture.md, *State message*, *Console
// object*, *Player message relay*). schema.json describes the same types. Each bigint value travels
// as decimal text. Each time is in Unix milliseconds.

/** The fee prices of the basechain: config parameters 21 (gas) and 25 (forward). */
export interface FeePricesMessage {
  readonly gas: {
    readonly flatGasLimit: string;
    readonly flatGasPrice: string;
    readonly gasPrice: string;
  };
  readonly forward: {
    readonly lumpPrice: string;
    readonly bitPrice: string;
    readonly cellPrice: string;
  };
}

/** The last Timeout to a table: its round id, its send time and its state. */
export interface LastTimeoutMessage {
  readonly roundId: string;
  readonly sentAt: number;
  readonly state: 'sent' | 'confirmed';
}

/** The maintainer field of a state message: only the values of that table. */
export interface MaintainerField {
  readonly lastTimeout: LastTimeoutMessage | null;
  /** The exit code of the last failed Timeout, after 3 failed Timeouts for the current round id. */
  readonly timeoutFailing: { readonly exitCode: number } | null;
}

/** One seat of a table, in the seat order. */
export interface SeatMessage {
  readonly seatKey: number;
  readonly player: string;
  readonly paid: boolean;
  readonly pendingSkip: boolean;
  readonly timeoutCount: number;
}

/** The turn of the player on turn. */
export interface TurnMessage {
  readonly seatKey: number;
  readonly player: string;
  readonly gate1: number;
  readonly gate2: number;
  readonly deadline: number;
}

/** The copy of the table state that the table object keeps. */
export interface TableStateMessage {
  readonly seats: readonly SeatMessage[];
  readonly balances: readonly { readonly player: string; readonly balance: string }[];
  readonly pot: string;
  readonly roundId: string;
  readonly turn: TurnMessage | null;
}

// WIP not final: docs/specs/architecture.md State message, tracked in M4 — the state message also carries the table config and version
/** The config of a table from `get_config()`, with no version and no addresses. */
export interface TableConfigMessage {
  readonly blind: string;
  readonly turnTime: number;
  readonly deckCount: number;
  readonly minPlayers: number;
  readonly maxSeats: number;
}

/** The version of a table from `get_version()`. */
export interface TableVersionMessage {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}
// WIP end: docs/specs/architecture.md State message

/** A message of the table object to each browser of the table. */
export interface StateMessage {
  readonly kind: 'state';
  /** `null` while the table is not ready or out of date. */
  readonly table: TableStateMessage | null;
  readonly tableStatus: 'ready' | 'notReady' | 'outOfDate';
  // WIP not final: docs/specs/architecture.md State message, tracked in M4 — the state message also carries the table config and version
  /** The config of a ready table. `null` while the table is not ready or out of date. */
  readonly config: TableConfigMessage | null;
  /** The version of the table. `null` while the table is not ready. */
  readonly version: TableVersionMessage | null;
  // WIP end: docs/specs/architecture.md State message
  readonly blockTime: number;
  readonly feePrices: FeePricesMessage;
  readonly maintainer: MaintainerField;
}

/** The maintainer status of a console message. */
export interface MaintainerStatusMessage {
  readonly address: string;
  readonly ton: string;
  readonly timeoutsSent: number;
  readonly lastTimeout: { readonly table: string; readonly timeout: LastTimeoutMessage } | null;
  readonly state: 'ok' | 'low' | 'too low' | 'lost contact';
}

/** One open result of a test player wallet of the console channel. */
export type OpenResultMessage =
  | { readonly kind: 'refused'; readonly queryId: string; readonly exitCode: number }
  // WIP not final: docs/specs/architecture.md Console object, tracked in M4 — a bounce whose failed table transaction is not indexed gets a null exit code
  | { readonly kind: 'bounced'; readonly queryId: string; readonly exitCode: number | null }
  // WIP end: docs/specs/architecture.md Console object
  | { readonly kind: 'opened'; readonly queryId: string; readonly table: string }
  | { readonly kind: 'accepted'; readonly queryId: string; readonly openedAt: number };

/** One test player wallet of the console channel. */
export interface WalletMessage {
  readonly address: string;
  readonly seqno: number;
  readonly ton: string;
  readonly dgs: string;
}

/** A message of the console object to each open console channel. */
export interface ConsoleMessage {
  readonly kind: 'console';
  readonly blockTime: number;
  readonly feePrices: FeePricesMessage;
  readonly maintainer: MaintainerStatusMessage;
  readonly tables: readonly string[];
  readonly openResults: readonly OpenResultMessage[];
  readonly wallets: readonly WalletMessage[];
}

/** The first message of the backend on each WebSocket. */
export interface HelloMessage {
  readonly kind: 'hello';
  readonly version: string;
}

/** The first message of the browser on the console channel. */
export interface ConsoleHello {
  readonly kind: 'wallets';
  readonly addresses: readonly string[];
}

/** A relay request: one signed external message as a base64 BOC. */
export interface RelayRequest {
  readonly boc: string;
}

/** The answer of the relay. */
export type RelayResponse = { readonly ok: true; readonly hash: string } | { readonly ok: false; readonly error: string };
