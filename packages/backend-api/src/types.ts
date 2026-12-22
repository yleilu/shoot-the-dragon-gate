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

/** The turn of the predicted copy. The draw decides the gate cards and the deadline, so they are null. */
export interface PredictedTurnMessage {
  readonly seatKey: number;
  readonly player: string;
  readonly gate1: null;
  readonly gate2: null;
  readonly deadline: null;
}

/** The predicted copy: the confirmed copy after each predicted message, up to the draw. */
export interface PredictedTableMessage {
  readonly seats: readonly SeatMessage[];
  readonly balances: readonly { readonly player: string; readonly balance: string }[];
  readonly pot: string;
  /** The round id of the confirmed copy. */
  readonly roundId: string;
  readonly turn: PredictedTurnMessage | null;
}

/** A message that the backend predicts: a Timeout, a Pass or a Leave that waits for its transaction. */
export interface PredictedMessage {
  readonly kind: 'timeout' | 'pass' | 'leave';
  readonly hash: string;
  readonly roundId: string;
  readonly player: string;
  readonly sentAt: number;
  /** True when this message ends a round, set by the table object at the add of the message. */
  readonly endsRound: boolean;
}

/** The prediction field of a state message: the predicted copy and the predicted messages. */
export interface PredictionField {
  readonly table: PredictedTableMessage;
  readonly messages: readonly PredictedMessage[];
}

/** A predicted message that left the prediction, with its outcome. */
export interface RemovedPredictionMessage {
  readonly kind: 'timeout' | 'pass' | 'leave';
  readonly hash: string;
  readonly roundId: string;
  readonly player: string;
  readonly outcome: 'confirmed' | 'rolledBack';
  readonly reason: 'differs' | 'exitCode' | 'roundChanged' | 'messageExpired' | 'timeoutFailing' | null;
  /** The exit code for the reason `exitCode`, else null. */
  readonly exitCode: number | null;
}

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

/**
 * One recent event of a table. `hash` is the hash of the message of its transaction. For a message
 * that the relay sent, it is the hash that the relay returned.
 */
export interface TableEventMessage {
  /** The lt of the transaction of the event. */
  readonly lt: string;
  readonly hash: string;
  /** The body of the event as a base64 BOC (`contracts/table.md`, *Events*). */
  readonly body: string;
}

/**
 * A transaction of a table that failed with an exit code, whose sender is not the maintainer wallet
 * and not GameLobby (`architecture.md`, *Terms*). A failed message from a different contract, for
 * example a jetton wallet, is also a refused transaction.
 */
export interface RefusedTransactionMessage {
  readonly sender: string;
  readonly exitCode: number;
  /** The hash of the message, as for `TableEventMessage`. */
  readonly hash: string;
}

/** A message of the table object to each browser of the table. */
export interface StateMessage {
  readonly kind: 'state';
  /** `null` while the table is not ready or out of date. */
  readonly table: TableStateMessage | null;
  readonly tableStatus: 'ready' | 'notReady' | 'outOfDate';
  /** The config of a ready table. `null` while the table is not ready or out of date. */
  readonly config: TableConfigMessage | null;
  /** The version of the table. `null` while the table is not ready. */
  readonly version: TableVersionMessage | null;
  readonly blockTime: number;
  readonly feePrices: FeePricesMessage;
  /** The last 50 events of the table, in `lt` order. */
  readonly events: readonly TableEventMessage[];
  /** The last 10 refused transactions of the table, in `lt` order. */
  readonly refused: readonly RefusedTransactionMessage[];
  readonly maintainer: MaintainerField;
  /** `null` while no predicted message waits. */
  readonly prediction: PredictionField | null;
  /** The last predicted messages that left the prediction. */
  readonly removedPredictions: readonly RemovedPredictionMessage[];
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
  /** `exitCode` is null when the backend could not read the failed table transaction of the bounce. */
  | { readonly kind: 'bounced'; readonly queryId: string; readonly exitCode: number | null }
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
  /** The address of GameLobby, from the environment of the backend. */
  readonly lobby: string;
  /** The address of the jetton master of DGS, from the environment of the backend. */
  readonly jettonMaster: string;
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

/** A message of the browser on each channel: the state of the connection, `architecture.md` *Idle connections*. */
export interface ActivityReport {
  readonly kind: 'activity';
  readonly state: 'active' | 'idle';
}

/** A relay request: one signed external message as a base64 BOC. */
export interface RelayRequest {
  readonly boc: string;
}

/** The answer of the relay. */
export type RelayResponse = { readonly ok: true; readonly hash: string } | { readonly ok: false; readonly error: string };
