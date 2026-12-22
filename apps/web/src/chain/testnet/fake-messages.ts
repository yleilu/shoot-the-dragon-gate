import type { ConsoleMessage, PredictionField, RemovedPredictionMessage, StateMessage, TableStateMessage } from '@stdg/backend-api';

// The backend messages of the testnet tests. The unit tests and the browser tests share them, so this
// file imports no JSON file: the browser test runner cannot load one.

/** The fake time that each testnet test starts at. */
export const START_MS = Date.parse('2026-12-19T12:00:00Z');

/** The fee prices of a backend message. The reads of this task use no fee price. */
export const FEE_PRICES: ConsoleMessage['feePrices'] = {
  gas: { flatGasLimit: '100', flatGasPrice: '40000', gasPrice: '26214400' },
  forward: { lumpPrice: '400000', bitPrice: '26214400', cellPrice: '2621440000' },
};

/** Two lobby tables, in the raw address form. */
export const TABLE_A = `0:${'a'.repeat(64)}`;
export const TABLE_B = `0:${'b'.repeat(64)}`;

/** The test addresses of GameLobby and of the jetton master of DGS, in the raw form. */
export const LOBBY = `0:${'d'.repeat(64)}`;
export const JETTON_MASTER = `0:${'e'.repeat(64)}`;

/** A console message with one lobby table, an ok maintainer and no wallet. */
export const consoleMessage = (overrides: Partial<ConsoleMessage> = {}): ConsoleMessage => ({
  kind: 'console',
  blockTime: START_MS,
  lobby: LOBBY,
  jettonMaster: JETTON_MASTER,
  feePrices: FEE_PRICES,
  maintainer: { address: `0:${'c'.repeat(64)}`, ton: '5000000000', timeoutsSent: 2, lastTimeout: null, state: 'ok' },
  tables: [TABLE_A],
  openResults: [],
  wallets: [],
  ...overrides,
});

/** The table state of a state message: no seat, no turn, round 1. */
export const tableState = (overrides: Partial<TableStateMessage> = {}): TableStateMessage => ({
  seats: [],
  balances: [],
  pot: '0',
  roundId: '1',
  turn: null,
  ...overrides,
});

/** A state message of a ready table of version 0.1.0 with `tableState()`, a blind of 1 DGS, no recent event and an empty maintainer field. */
export const stateMessage = (overrides: Partial<StateMessage> = {}): StateMessage => ({
  kind: 'state',
  table: tableState(),
  tableStatus: 'ready',
  config: { blind: '1000000000', turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 },
  version: { major: 0, minor: 1, patch: 0 },
  blockTime: START_MS,
  feePrices: FEE_PRICES,
  events: [],
  refused: [],
  maintainer: { lastTimeout: null, timeoutFailing: null },
  prediction: null,
  removedPredictions: [],
  ...overrides,
});

/** A prediction field: no predicted message and `tableState()` with no turn as the predicted copy. */
export const predictionField = (overrides: Partial<PredictionField> = {}): PredictionField => ({
  table: { ...tableState(), turn: null },
  messages: [],
  ...overrides,
});

/** A removed prediction: a Timeout that the chain rolled back with the exit code 1304. */
export const removedPrediction = (overrides: Partial<RemovedPredictionMessage> = {}): RemovedPredictionMessage => ({
  kind: 'timeout',
  hash: 'removed-1',
  roundId: '1',
  player: `0:${'1'.repeat(64)}`,
  outcome: 'rolledBack',
  reason: 'exitCode',
  exitCode: 1304,
  ...overrides,
});
