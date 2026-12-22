import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020';
import schema from '../schema.json';
import type {
  ActivityReport,
  ConsoleHello,
  ConsoleMessage,
  FeePricesMessage,
  HelloMessage,
  LastTimeoutMessage,
  MaintainerField,
  MaintainerStatusMessage,
  OpenResultMessage,
  PredictedMessage,
  PredictedTableMessage,
  PredictedTurnMessage,
  PredictionField,
  RefusedTransactionMessage,
  RemovedPredictionMessage,
  RelayRequest,
  RelayResponse,
  SeatMessage,
  StateMessage,
  TableConfigMessage,
  TableEventMessage,
  TableStateMessage,
  TableVersionMessage,
  TurnMessage,
  WalletMessage
} from './types';

const TABLE = 'EQBvW8Z5huBkMJYdnfAEM5JqTNkuWX3diqYENkWsIL0XggGG';
const PLAYER = 'EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpaOg8xqB2N';

const feePrices = {
  gas: { flatGasLimit: '100', flatGasPrice: '40000', gasPrice: '26214400' },
  forward: { lumpPrice: '400000', bitPrice: '26214400', cellPrice: '2621440000' }
} satisfies FeePricesMessage;

const lastTimeout = { roundId: '7', sentAt: 1_766_300_000_000, state: 'sent' } satisfies LastTimeoutMessage;

const maintainer = {
  lastTimeout,
  timeoutFailing: { exitCode: 1101 }
} satisfies MaintainerField;

const seat = { seatKey: 0, player: PLAYER, paid: true, pendingSkip: false, timeoutCount: 1 } satisfies SeatMessage;

const turn = { seatKey: 0, player: PLAYER, gate1: 3, gate2: 11, deadline: 1_766_300_060_000 } satisfies TurnMessage;

const table = {
  seats: [seat],
  balances: [{ player: PLAYER, balance: '1000000000' }],
  pot: '200000000',
  roundId: '7',
  turn
} satisfies TableStateMessage;

const config = { blind: '1000000000', turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 } satisfies TableConfigMessage;

const version = { major: 0, minor: 1, patch: 0 } satisfies TableVersionMessage;

const event = { lt: '120', hash: 'aGFzaA==', body: 'te6cckEBAQEAAgAAAEysuc0=' } satisfies TableEventMessage;

const refused = { sender: PLAYER, exitCode: 1203, hash: 'aGFzaA==' } satisfies RefusedTransactionMessage;

const predictedTurn = { seatKey: 0, player: PLAYER, gate1: null, gate2: null, deadline: null } satisfies PredictedTurnMessage;

const predictedTable = {
  seats: [seat],
  balances: [{ player: PLAYER, balance: '1000000000' }],
  pot: '200000000',
  roundId: '7',
  turn: predictedTurn
} satisfies PredictedTableMessage;

const predictedMessage = {
  kind: 'pass',
  hash: 'aGFzaA==',
  roundId: '7',
  player: PLAYER,
  sentAt: 1_766_300_000_000,
  endsRound: true
} satisfies PredictedMessage;

const prediction = { table: predictedTable, messages: [predictedMessage] } satisfies PredictionField;

const removed = {
  kind: 'timeout',
  hash: 'aGFzaA==',
  roundId: '7',
  player: PLAYER,
  outcome: 'rolledBack',
  reason: 'differs',
  exitCode: null
} satisfies RemovedPredictionMessage;

const state = {
  kind: 'state',
  table,
  tableStatus: 'ready',
  config,
  version,
  blockTime: 1_766_300_000_000,
  feePrices,
  events: [event],
  refused: [refused],
  maintainer,
  prediction,
  removedPredictions: [removed]
} satisfies StateMessage;

const maintainerStatus = {
  address: PLAYER,
  ton: '5000000000',
  timeoutsSent: 3,
  lastTimeout: { table: TABLE, timeout: lastTimeout },
  state: 'ok'
} satisfies MaintainerStatusMessage;

const openResult = { kind: 'opened', queryId: '42', table: TABLE } satisfies OpenResultMessage;

const wallet = { address: PLAYER, seqno: 4, ton: '900000000', dgs: '5000000000' } satisfies WalletMessage;

const consoleMessage = {
  kind: 'console',
  blockTime: 1_766_300_000_000,
  lobby: TABLE,
  jettonMaster: TABLE,
  feePrices,
  maintainer: maintainerStatus,
  tables: [TABLE],
  openResults: [openResult],
  wallets: [wallet]
} satisfies ConsoleMessage;

const hello = { kind: 'hello', version: '0.1.0' } satisfies HelloMessage;

const consoleHello = { kind: 'wallets', addresses: [PLAYER] } satisfies ConsoleHello;

const activityReport = { kind: 'activity', state: 'idle' } satisfies ActivityReport;

const relayRequest = { boc: 'te6cckEBAQEAAgAAAEysuc0=' } satisfies RelayRequest;

const relayResponse = { ok: false, error: 'the target is not a contract of this game' } satisfies RelayResponse;

// One fixture for each exported type, keyed by the type name.
const fixtures: Readonly<Record<string, Record<string, unknown>>> = {
  FeePricesMessage: feePrices,
  LastTimeoutMessage: lastTimeout,
  MaintainerField: maintainer,
  SeatMessage: seat,
  TurnMessage: turn,
  TableStateMessage: table,
  TableConfigMessage: config,
  TableVersionMessage: version,
  TableEventMessage: event,
  RefusedTransactionMessage: refused,
  PredictedTurnMessage: predictedTurn,
  PredictedTableMessage: predictedTable,
  PredictedMessage: predictedMessage,
  PredictionField: prediction,
  RemovedPredictionMessage: removed,
  StateMessage: state,
  MaintainerStatusMessage: maintainerStatus,
  OpenResultMessage: openResult,
  WalletMessage: wallet,
  ConsoleMessage: consoleMessage,
  HelloMessage: hello,
  ConsoleHello: consoleHello,
  ActivityReport: activityReport,
  RelayRequest: relayRequest,
  RelayResponse: relayResponse
};

const ajv = new Ajv2020({ strict: true });
ajv.addSchema(schema);

const validatorOf = (name: string): ((value: unknown) => boolean) => {
  const validate = ajv.getSchema(`${schema.$id}#/$defs/${name}`);
  if (validate === undefined) {
    throw new Error(`The schema has no definition ${name}`);
  }

  return (value) => validate(value) === true;
};

const withoutField = (fixture: Record<string, unknown>, field: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fixture).filter(([key]) => key !== field));

describe('backend API schema', () => {
  test('versioning#2 each fixture message of the backend API passes the schema', () => {
    Object.entries(fixtures).forEach(([name, fixture]) => {
      expect({ name, valid: validatorOf(name)(fixture) }).toEqual({ name, valid: true });
    });
  });

  test('versioning#2 the names of the schema definitions equal the names of the exported types', () => {
    const source = readFileSync(new URL('./types.ts', import.meta.url), 'utf8');
    const typeNames = [...source.matchAll(/export (?:interface|type) (\w+)/g)].map(([, name]) => name).sort();

    expect(Object.keys(schema.$defs).sort()).toEqual(typeNames);
    expect(Object.keys(fixtures).sort()).toEqual(typeNames);
  });

  test('versioning#2 a fixture with a missing required field fails the schema', () => {
    Object.entries(fixtures).forEach(([name, fixture]) => {
      Object.keys(fixture).forEach((field) => {
        expect({ name, field, valid: validatorOf(name)(withoutField(fixture, field)) }).toEqual({
          name,
          field,
          valid: false
        });
      });
    });
  });

  test('versioning#3 a state message of a table that is not ready has no config and no version', () => {
    const valid = validatorOf('StateMessage');

    expect(valid({ ...state, table: null, tableStatus: 'notReady', config: null, version: null })).toBe(true);
    expect(valid({ ...state, config: { ...config, blind: 1 } })).toBe(false);
  });

  test('architecture#4 a state message holds a prediction field next to the table copy, and a null prediction field passes', () => {
    const valid = validatorOf('StateMessage');

    expect(valid({ ...state, prediction: null, removedPredictions: [] })).toBe(true);
    expect(valid({ ...state, prediction: { table: { ...predictedTable, turn: { ...predictedTurn, gate1: 3 } }, messages: [] } })).toBe(false);
  });

  test('architecture#13 the schema holds the activity report', () => {
    const valid = validatorOf('ActivityReport');

    expect([{ kind: 'activity', state: 'idle' }, { kind: 'activity', state: 'active' }].map(valid)).toEqual([true, true]);
    expect([{ kind: 'activity', state: 'away' }, { kind: 'activity' }].map(valid)).toEqual([false, false]);
  });

  test('architecture#11 a removed prediction has an outcome, a reason or null, and an exit code or null', () => {
    const valid = validatorOf('RemovedPredictionMessage');

    expect(valid({ ...removed, outcome: 'confirmed', reason: null, exitCode: null })).toBe(true);
    expect(valid({ ...removed, reason: 'exitCode', exitCode: 1100 })).toBe(true);
    expect(valid({ ...removed, reason: 'unknown' })).toBe(false);
  });

  test('architecture#4 a bounced open result has an exit code or null, and a refused open result has an exit code only', () => {
    const bounced = (exitCode: number | null) => ({ kind: 'bounced', queryId: '7', exitCode }) satisfies OpenResultMessage;
    const valid = validatorOf('OpenResultMessage');

    expect([bounced(9), bounced(null)].map(valid)).toEqual([true, true]);
    expect(valid({ kind: 'refused', queryId: '7', exitCode: null })).toBe(false);
  });
  test('versioning#2 each variant of a union message passes the schema, and a variant with a missing field fails', () => {
    const variants: Readonly<Record<string, readonly Record<string, unknown>[]>> = {
      OpenResultMessage: [
        { kind: 'refused', queryId: '1', exitCode: 9 },
        { kind: 'bounced', queryId: '2', exitCode: 9 },
        { kind: 'bounced', queryId: '2', exitCode: null },
        { kind: 'opened', queryId: '3', table: TABLE },
        { kind: 'accepted', queryId: '4', openedAt: 1_766_300_000_000 }
      ],
      RelayResponse: [
        { ok: true, hash: 'abc' },
        { ok: false, error: 'refused' }
      ]
    };

    Object.entries(variants).forEach(([name, list]) => {
      list.forEach((variant) => {
        expect({ name, variant, valid: validatorOf(name)(variant) }).toEqual({ name, variant, valid: true });
        Object.keys(variant).forEach((field) => {
          expect({ name, variant, field, valid: validatorOf(name)(withoutField(variant, field)) }).toEqual({
            name,
            variant,
            field,
            valid: false
          });
        });
      });
    });
  });

  test('versioning#2 a nested inline object with a missing field fails the schema', () => {
    const cases: readonly (readonly [string, Record<string, unknown>, (value: Record<string, unknown>) => Record<string, unknown>])[] = [
      ...Object.keys(feePrices.gas).map((field) => ['FeePricesMessage', feePrices, (v: Record<string, unknown>) => ({ ...v, gas: withoutField(v.gas as Record<string, unknown>, field) })] as const),
      ...Object.keys(feePrices.forward).map((field) => ['FeePricesMessage', feePrices, (v: Record<string, unknown>) => ({ ...v, forward: withoutField(v.forward as Record<string, unknown>, field) })] as const),
      ['TableStateMessage', table, (v) => ({ ...v, balances: [{ player: PLAYER }] })],
      ['TableStateMessage', table, (v) => ({ ...v, balances: [{ balance: '1' }] })],
      ['MaintainerField', maintainer, (v) => ({ ...v, timeoutFailing: {} })],
      ['MaintainerStatusMessage', maintainerStatus, (v) => ({ ...v, lastTimeout: { timeout: lastTimeout } })],
      ['MaintainerStatusMessage', maintainerStatus, (v) => ({ ...v, lastTimeout: { table: TABLE } })]
    ];

    cases.forEach(([name, fixture, broken], index) => {
      expect({ index, name, valid: validatorOf(name)(fixture) }).toEqual({ index, name, valid: true });
      expect({ index, name, valid: validatorOf(name)(broken(fixture)) }).toEqual({ index, name, valid: false });
    });
  });
});
