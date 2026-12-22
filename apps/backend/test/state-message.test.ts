// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Join, PotChanged, RoundEnded, RoundStarted, SeatAdded, UpkeepState } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { reset } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { relayBoc } from '../src/relay';
import { advanceBy, FAKE_START_MS, useFakeClock } from './fake-clock';
import { addTableTransaction, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { signedBocOf } from './player-wallet';
import { depsOf, join, PLAYER, setRelayChain, TABLE, TABLE_RAW } from './relay-fixtures';
import { closeSockets, openTableSocket } from './sockets';
import { until } from './until';
import type { Cell } from '@ton/core';
import type { StateMessage } from '@stdg/backend-api';
import type { ClientSocket } from './sockets';
import type { FakeTonApi } from './fake-ton-api';

// The recent events and the refused transactions of a state message (architecture.md, *State message*).

const READ_INTERVAL_MS = 2_000;
const STEP_MS = 1_000;
const RELAY_HASH = 'fake-hash-1';
const JOIN_BELOW_BLIND = 1203;
const MAX_EVENTS = 50;
const MAX_REFUSED = 10;

const stubs = () => [exports.TableObject.getByName(TABLE_RAW)];
const bocOf = (cell: Cell): string => cell.toBoc().toString('base64');

// Opens the WebSocket of the table and takes the hello and the first state message.
const connect = async (): Promise<{ readonly socket: ClientSocket; readonly first: StateMessage }> => {
  const socket = await openTableSocket(TABLE);
  await socket.next();

  return { socket, first: (await socket.next()) as StateMessage };
};

// The last state message that came to the socket after the fake clock moved `ms` in steps of 1 s.
const lastStateAfter = async (socket: ClientSocket, ms: number): Promise<StateMessage> => {
  const states: StateMessage[] = [];
  for (let moved = 0; moved < ms; moved += STEP_MS) {
    await advanceBy(STEP_MS, stubs());
    states.push(...(socket.drain() as StateMessage[]));
  }
  await until(() => {
    states.push(...(socket.drain() as StateMessage[]));

    return states.length > 0;
  });
  const last = states.at(-1);
  if (last === undefined) {
    throw new Error('No state message came');
  }

  return last;
};

// A failed transaction of the table from the player: a Join that the table refuses. With `traceOf`,
// the trace of that relayed message holds it.
const refusedJoin = (fake: FakeTonApi, lt: bigint, hash: string, traceOf?: string): void => {
  fake.transactions.push({
    ...(traceOf === undefined ? {} : { traceOf }),
    account: TABLE_RAW,
    hash: `table-${lt}`,
    lt,
    nowMs: 0,
    inMessageHash: hash,
    inMessage: { source: PLAYER.address.toRawString(), body: bocOf(Join.toCell(Join.create())) },
    exitCode: JOIN_BELOW_BLIND
  });
};

describe('state message: recent events and refused transactions', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    setRelayChain(fake);
    addTableTransaction(fake, TABLE_RAW, 10n);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#4 a state message with no predicted message has a null prediction field and no removed prediction', async () => {
    const { first } = await connect();

    expect(first.prediction).toBeNull();
    expect(first.removedPredictions).toEqual([]);
  });

  test('architecture#4 demo#7 the state message holds the folded events of a round in lt order', async () => {
    const { socket, first } = await connect();
    const started = RoundStarted.toCell(RoundStarted.create({ roundId: 1n, player: PLAYER.address, gate1: 2n, gate2: 11n }));
    const upkeep = UpkeepState.toCell(UpkeepState.create({ roundId: 1n, playerOnTurn: PLAYER.address, turnDeadline: 0n }));
    const ended = RoundEnded.toCell(
      RoundEnded.create({ roundId: 1n, player: PLAYER.address, hitCard: 5n, choice: null, bet: 10n, outcome: 1n, amount: 10n })
    );
    addTableTransaction(fake, TABLE_RAW, 13n, [ended]);
    addTableTransaction(fake, TABLE_RAW, 12n, [started, upkeep]);
    const state = await lastStateAfter(socket, READ_INTERVAL_MS);

    expect(first.events).toEqual([]);
    expect(first.refused).toEqual([]);
    expect(state.events).toEqual([
      { lt: '12', hash: 'table-12', body: bocOf(started) },
      { lt: '12', hash: 'table-12', body: bocOf(upkeep) },
      { lt: '13', hash: 'table-13', body: bocOf(ended) }
    ]);
  });

  test('architecture#4 after 51 events and 11 refused transactions the state message holds the last 50 events and the last 10 refused transactions', async () => {
    const { socket } = await connect();
    Array.from({ length: 51 }, (_, index) => BigInt(11 + index)).forEach((lt) =>
      addTableTransaction(fake, TABLE_RAW, lt, [PotChanged.toCell(PotChanged.create({ pot: lt }))])
    );
    Array.from({ length: 11 }, (_, index) => BigInt(62 + index)).forEach((lt) => refusedJoin(fake, lt, `join-${lt}`));
    const state = await lastStateAfter(socket, READ_INTERVAL_MS);

    expect(state.events).toHaveLength(MAX_EVENTS);
    expect(state.events.at(0)).toMatchObject({ lt: '12' });
    expect(state.events.at(-1)).toMatchObject({ lt: '61' });
    expect(state.refused).toHaveLength(MAX_REFUSED);
    expect(state.refused.at(0)).toEqual({ sender: PLAYER.address.toRawString(), exitCode: JOIN_BELOW_BLIND, hash: 'join-63' });
    expect(state.refused.at(-1)).toMatchObject({ hash: 'join-72' });
  });

  test('architecture#4 demo#8 each event of an accepted relayed Join holds the hash that the relay returned', async () => {
    const { socket } = await connect();
    const { ok } = await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    const seated = SeatAdded.toCell(SeatAdded.create({ seatKey: 1n, player: PLAYER.address }));
    // The trace of the relayed message: the wallet transaction, then the table transaction of the Join.
    fake.transactions.push({ account: PLAYER.address.toRawString(), hash: 'wallet-tx', lt: 100n, nowMs: 0, inMessageHash: RELAY_HASH });
    fake.transactions.push({
      account: TABLE_RAW,
      hash: 'table-101',
      lt: 101n,
      nowMs: 0,
      inMessageHash: 'internal-join',
      traceOf: RELAY_HASH,
      inMessage: { source: PLAYER.address.toRawString(), body: bocOf(Join.toCell(Join.create())) },
      events: [bocOf(seated)]
    });
    setTableGetters(fake, TABLE_RAW, { seats: [{ seatKey: 1, player: PLAYER.address, timeoutCount: 0 }], balances: [], pot: 0n, roundId: 0n, turn: null });
    // A read of the browser folds the Join at 2 s, before the search finds it in the trace at 3 s.
    const state = await lastStateAfter(socket, 4 * STEP_MS);

    expect(ok).toBe(true);
    expect(state.events).toEqual([{ lt: '101', hash: RELAY_HASH, body: bocOf(seated) }]);
  });

  test('architecture#4 demo#8 a relayed Join that the table refuses gives a refused transaction with the sender, 1203 and the relay hash', async () => {
    const { socket } = await connect();
    await relayBoc({ boc: signedBocOf(PLAYER, [join()]) }, depsOf([TABLE]));
    fake.transactions.push({ account: PLAYER.address.toRawString(), hash: 'wallet-tx', lt: 100n, nowMs: 0, inMessageHash: RELAY_HASH });
    refusedJoin(fake, 101n, 'internal-join', RELAY_HASH);
    const state = await lastStateAfter(socket, 4 * STEP_MS);

    expect(state.refused).toEqual([{ sender: PLAYER.address.toRawString(), exitCode: JOIN_BELOW_BLIND, hash: RELAY_HASH }]);
    expect(state.events).toEqual([]);
  });
});
