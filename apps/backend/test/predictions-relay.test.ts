// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Pass } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { reset, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { relayBoc } from '../src/relay';
import { JOINS_KEY, PREDICTED_KEY } from '../src/prediction-store';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock } from './fake-clock';
import { setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { signedBocOf } from './player-wallet';
import { expectNoDrawValues } from './prediction-fixtures';
import { depsOf, join, leave, pass, PLAYER, PLAYER_JETTON_WALLET, SEARCH_PATH, setRelayChain, shoot, traceOfRelayed, countOf } from './relay-fixtures';
import { closeSockets, openTableSocket } from './sockets';
import { ALICE, BOB, DEADLINE_MS, NEXT_DEADLINE_MS, stubs, TABLE, TABLE_RAW, tableStub, timeoutFixtures } from './timeout-fixtures';
import { until } from './until';
import type { Address } from '@ton/core';
import type { StateMessage } from '@stdg/backend-api';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';
import type { PredictedEntry } from '../src/predictions';
import type { ClientSocket } from './sockets';
import type { TimeoutFixtures } from './timeout-fixtures';

// The prediction of a relayed Pass, Leave and Join (architecture.md, *Predicted messages*).

const BLIND = 1_000_000_000n;
const PLAYER_RAW = PLAYER.address.toRawString();
const [alice, bob] = [ALICE, BOB].map((address) => address.toRawString()) as [string, string];
const STEP_MS = 1_000;
const SEARCH_GRACE_MS = 7_000;
const EXPIRY_MS = 60_000;
const SEARCH_INTERVAL_MS = 3_000;
const PASS_REFUSED = 1302;
const BEFORE_TABLE_ERROR = 47;

const tenBlinds = (player: Address): readonly [Address, bigint] => [player, 10n * BLIND];

// PLAYER (key 1, with `count`) is on turn, Alice (key 2) follows, and the turn deadline is far away.
// Each seat is paid, each balance is 10 blinds, and the pot is 2 blinds.
const playerOnTurn = (count = 1, onTurn: Address = PLAYER.address): FakeTableState => ({
  seats: [
    { seatKey: 1, player: PLAYER.address, timeoutCount: count },
    { seatKey: 2, player: ALICE, timeoutCount: 0 }
  ],
  balances: [tenBlinds(PLAYER.address), tenBlinds(ALICE)],
  pot: 2n * BLIND,
  roundId: 3n,
  turn: { player: onTurn, gate1: 4, gate2: 9, deadlineS: NEXT_DEADLINE_MS / 1000 }
});

// Bob (key 1) and Alice (key 2, last seat) are seated, Alice is on turn, and PLAYER has a balance and no seat.
const aliceOnLastSeat = (): FakeTableState => ({
  seats: [
    { seatKey: 1, player: BOB, timeoutCount: 0 },
    { seatKey: 2, player: ALICE, timeoutCount: 0 }
  ],
  balances: [tenBlinds(BOB), tenBlinds(ALICE), tenBlinds(PLAYER.address)],
  pot: 2n * BLIND,
  roundId: 3n,
  turn: { player: ALICE, gate1: 4, gate2: 9, deadlineS: DEADLINE_MS / 1000 }
});

describe('predictions of relayed messages', () => {
  let fake: FakeTonApi;
  let fixtures: TimeoutFixtures;
  let lastLt: bigint;

  const takeLt = (): bigint => {
    lastLt += 1n;

    return lastLt;
  };

  const setTable = (state: FakeTableState, version?: readonly [number, number, number]): void => {
    setTableGetters(fake, TABLE_RAW, state, version);
  };

  // Each state message of a socket, in the order of arrival.
  const collect = (socket: ClientSocket, states: StateMessage[]): void => {
    states.push(...(socket.drain() as { kind: string }[]).filter(({ kind }) => kind === 'state') as StateMessage[]);
  };

  // The last state message that holds the property of `matches`.
  const stateWhere = async (socket: ClientSocket, matches: (state: StateMessage) => boolean): Promise<StateMessage> => {
    const states: StateMessage[] = [];
    await until(() => {
      collect(socket, states);

      return states.some(matches);
    });

    return states.findLast(matches) as StateMessage;
  };

  const withTurnOf = (player: Address): ((state: StateMessage) => boolean) => (state) =>
    state.prediction?.table.turn?.player === player.toRawString();

  const seatsOf = (state: StateMessage): (string | undefined)[] => state.prediction?.table.seats.map((seat) => seat.player) ?? [];

  const relay = async (...messages: Parameters<typeof signedBocOf>[1][number][]): Promise<Awaited<ReturnType<typeof relayBoc>>> =>
    relayBoc({ boc: signedBocOf(PLAYER, messages) }, depsOf([TABLE]));

  // Steps the fake clock 1 s at a time to `ms` after the start, and runs each due alarm.
  const stepTo = async (ms: number): Promise<void> => {
    while (Date.now() < FAKE_START_MS + ms) {
      await advanceBy(STEP_MS, stubs());
    }
  };

  const storedOf = <T>(key: string): Promise<T | undefined> => runInDurableObject(tableStub(), (_, state) => state.storage.get<T>(key));

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    lastLt = 10n;
    fixtures = timeoutFixtures(fake, takeLt);
    fake.blockTimeMs = FAKE_START_MS;
    setRelayChain(fake);
    setTable(playerOnTurn());
  });

  afterEach(() => {
    closeSockets();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('architecture#5 a relayed Pass of the player on turn gives a prediction with the round end, a timeout count of 0 and the next player', async () => {
    const socket = await openTableSocket(TABLE);
    expect(await relay(pass())).toEqual({ ok: true, hash: 'fake-hash-1' });
    const { prediction } = await stateWhere(socket, (state) => state.prediction !== null);

    expect(prediction?.messages).toEqual([expect.objectContaining({ kind: 'pass', hash: 'fake-hash-1', roundId: '3', player: PLAYER_RAW })]);
    expect(prediction?.table.seats.find((seat) => seat.player === PLAYER_RAW)?.timeoutCount).toBe(0);
    expect(prediction?.table.turn?.player).toBe(alice);
    expectNoDrawValues(prediction as NonNullable<typeof prediction>, '3');
  });

  test('architecture#5 a relayed Pass of a player who is not on turn gives no prediction', async () => {
    setTable(playerOnTurn(1, ALICE));
    const socket = await openTableSocket(TABLE);
    await relay(pass());
    await tableStub().wake(null);
    const states: StateMessage[] = [];
    await until(() => {
      collect(socket, states);

      return states.length > 1;
    });

    expect(states.map(({ prediction }) => prediction)).toEqual(states.map(() => null));
    expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toBeUndefined();
  });

  test('architecture#5 a relayed Leave of a seated player who is not on turn predicts the removal of that seat and no turn change', async () => {
    setTable(playerOnTurn(0, ALICE));
    const socket = await openTableSocket(TABLE);
    await relay(leave());
    const { prediction } = await stateWhere(socket, (state) => state.prediction !== null);

    expect(prediction?.messages).toEqual([expect.objectContaining({ kind: 'leave', player: PLAYER_RAW })]);
    expect(seatsOf({ prediction } as StateMessage)).toEqual([alice]);
    expect(prediction?.table.turn?.player).toBe(alice);
    expectNoDrawValues(prediction as NonNullable<typeof prediction>, '3');
  });

  test('architecture#6 a relayed Leave of the player on turn predicts the round end and the next player', async () => {
    // A third seat keeps the table at its minimum players after the Leave.
    const base = playerOnTurn(0);
    setTable({
      ...base,
      seats: [...base.seats, { seatKey: 3, player: BOB, timeoutCount: 0 }],
      balances: [...base.balances, tenBlinds(BOB)],
      pot: 3n * BLIND
    });
    const socket = await openTableSocket(TABLE);
    await relay(leave());
    const { prediction } = await stateWhere(socket, (state) => state.prediction !== null);

    expect(seatsOf({ prediction } as StateMessage)).toEqual([alice, bob]);
    expect(prediction?.table.turn?.player).toBe(alice);
    expectNoDrawValues(prediction as NonNullable<typeof prediction>, '3');
  });

  test('architecture#7 a relayed Join and a relayed Shoot with no predicted message give a null prediction field', async () => {
    setTable({ ...playerOnTurn(), seats: [{ seatKey: 1, player: ALICE, timeoutCount: 0 }], turn: null });
    const socket = await openTableSocket(TABLE);
    await relay(join());
    await relay(shoot());
    await tableStub().wake(null);
    const states: StateMessage[] = [];
    await until(() => {
      collect(socket, states);

      return states.length > 1;
    });

    // The Join is a pending Join, so the mechanism is active, and it gives no prediction field.
    expect(await storedOf<{ hash: string; player: string }[]>(JOINS_KEY)).toEqual([{ hash: 'fake-hash-1', player: PLAYER_RAW }]);
    expect(states.map(({ prediction }) => prediction)).toEqual(states.map(() => null));
  });

  test('architecture#10 a Timeout of the player on the last seat, then a relayed Join, predicts the new seat as next. A relayed Leave of that player moves the predicted turn to the player after it', async () => {
    setTable(aliceOnLastSeat());
    const socket = await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    expect((await stateWhere(socket, withTurnOf(BOB))).prediction?.messages).toEqual([expect.objectContaining({ kind: 'timeout' })]);
    await relay(join());
    const afterJoin = await stateWhere(socket, withTurnOf(PLAYER.address));
    await relay(leave());
    const afterLeave = await stateWhere(socket, (state) => withTurnOf(BOB)(state) && !seatsOf(state).includes(PLAYER_RAW) && state.prediction?.messages.length === 2);

    expect(seatsOf(afterJoin)).toEqual([bob, alice, PLAYER_RAW]);
    expectNoDrawValues(afterJoin.prediction as NonNullable<typeof afterJoin.prediction>, '3');
    expect(afterLeave.prediction?.messages.map(({ kind }) => kind)).toEqual(['timeout', 'leave']);
    expectNoDrawValues(afterLeave.prediction as NonNullable<typeof afterLeave.prediction>, '3');
  });

  describe('the end of a relayed message', () => {
    // The table transaction of a Pass of PLAYER that the table refuses, in the trace of the relayed message.
    const refusedPass = { exitCode: PASS_REFUSED, inMessage: { source: PLAYER_RAW, body: Pass.toCell(Pass.create()).toBoc().toString('base64') } };

    test('architecture#11 a relayed Pass that the table refuses with 1302 gives exitCode 1302', async () => {
      const socket = await openTableSocket(TABLE);
      const nextInTrace = traceOfRelayed(fake, [TABLE], refusedPass);
      await relay(pass());
      await stateWhere(socket, (state) => state.prediction !== null);
      nextInTrace();
      nextInTrace();
      await stepTo(SEARCH_INTERVAL_MS);
      const state = await stateWhere(socket, (candidate) => candidate.removedPredictions.length > 0);

      expect(state.removedPredictions).toEqual([
        { kind: 'pass', hash: 'fake-hash-1', roundId: '3', player: PLAYER_RAW, outcome: 'rolledBack', reason: 'exitCode', exitCode: PASS_REFUSED }
      ]);
      expect(state.prediction).toBeNull();
    });

    test('architecture#11 a relayed Leave whose search ends with no table transaction gives messageExpired', async () => {
      const socket = await openTableSocket(TABLE);
      await relay(leave());
      await stateWhere(socket, (state) => state.prediction !== null);
      await stepTo(EXPIRY_MS + SEARCH_GRACE_MS);
      const state = await stateWhere(socket, (candidate) => candidate.removedPredictions.length > 0);

      expect(state.removedPredictions).toEqual([
        { kind: 'leave', hash: 'fake-hash-1', roundId: '3', player: PLAYER_RAW, outcome: 'rolledBack', reason: 'messageExpired', exitCode: null }
      ]);
      expect(state.prediction).toBeNull();
    });

    // Alice has a predicted Timeout, then PLAYER sends a Join: the prediction holds the new seat.
    const withJoinAfterTimeout = async (): Promise<ClientSocket> => {
      setTable(aliceOnLastSeat());
      const socket = await openTableSocket(TABLE);
      await fixtures.fireDeadline();
      await stateWhere(socket, withTurnOf(BOB));
      await relay(join());
      await stateWhere(socket, withTurnOf(PLAYER.address));
      expect(await storedOf<{ hash: string }[]>(JOINS_KEY)).toEqual([{ hash: 'fake-hash-2', player: PLAYER_RAW }]);

      return socket;
    };

    test('architecture#10 a relayed Join whose search ends with no table transaction leaves the predicted copy', async () => {
      const socket = await withJoinAfterTimeout();
      await advanceTo(Date.now() + EXPIRY_MS + SEARCH_GRACE_MS, stubs());
      const state = await stateWhere(socket, (candidate) => candidate.prediction !== null && !seatsOf(candidate).includes(PLAYER_RAW));

      expect(seatsOf(state)).toEqual([bob, alice]);
      expectNoDrawValues(state.prediction as NonNullable<typeof state.prediction>, '3');
      expect(await storedOf(JOINS_KEY)).toEqual([]);
    });

    test('architecture#10 a relayed Join whose jetton or wallet transaction fails before the table leaves the predicted copy', async () => {
      const socket = await withJoinAfterTimeout();
      const nextInTrace = traceOfRelayed(fake, [PLAYER_JETTON_WALLET], { exitCode: BEFORE_TABLE_ERROR }, 'fake-hash-2');
      nextInTrace();
      nextInTrace();
      await advanceBy(SEARCH_INTERVAL_MS, stubs());
      const state = await stateWhere(socket, (candidate) => candidate.prediction !== null && !seatsOf(candidate).includes(PLAYER_RAW));

      expect(countOf(fake, SEARCH_PATH)).toBeGreaterThan(0);
      expect(seatsOf(state)).toEqual([bob, alice]);
      expectNoDrawValues(state.prediction as NonNullable<typeof state.prediction>, '3');
      expect(await storedOf(JOINS_KEY)).toEqual([]);
      expect(state.refused).toEqual([{ sender: PLAYER_RAW, exitCode: BEFORE_TABLE_ERROR, hash: 'fake-hash-2' }]);
    });
  });

  test('architecture#1 a relayed Pass to an out-of-date table makes no prediction and throws nothing', async () => {
    setTable(playerOnTurn(), [0, 0, 5]);
    const socket = await openTableSocket(TABLE);
    const answer = await relay(pass());
    await tableStub().wake(null);
    const states: StateMessage[] = [];
    await until(() => {
      collect(socket, states);

      return states.length > 1;
    });

    expect(answer).toEqual({ ok: true, hash: 'fake-hash-1' });
    expect(states.map(({ prediction }) => prediction)).toEqual(states.map(() => null));
    expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toBeUndefined();
  });
});
