// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Join, Outcome, Pass, RoundEnded, RoundStarted, SeatAdded, SeatRemovedReason, UpkeepState } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { abortAllDurableObjects, reset, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PREDICTED_KEY, PredictionStore, REMOVED_KEY } from '../src/prediction-store';
import { advanceBy, advanceTo, FAKE_START_MS, useFakeClock } from './fake-clock';
import { addTableTransaction, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { expectNoDrawValues, turnPassEvents } from './prediction-fixtures';
import { addressOf, closeSockets, openTableSocket } from './sockets';
import { ALICE, BOB, DEADLINE_MS, FAILED_EXIT_CODE, MAINTAINER, NEXT_DEADLINE_MS, SEARCH_INTERVAL_MS, stubs, TABLE, TABLE_RAW, tableStub, timeoutFixtures } from './timeout-fixtures';
import { until } from './until';
import type { StateMessage } from '@stdg/backend-api';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';
import type { FailedTimeouts } from '../src/timeout-schedule';
import type { PredictedEntry, RemovedEntry } from '../src/predictions';
import type { Cell } from '@ton/core';
import type { ClientSocket } from './sockets';
import type { TimeoutFixtures } from './timeout-fixtures';

const BLIND = 1_000_000_000n;
const CAROL = addressOf(0xc0);
const [alice, bob] = [ALICE, BOB].map((address) => address.toRawString()) as [string, string];

// Alice (key 1) is on turn in round 3 with her count, Bob (key 2) follows. Each seat is paid, each
// balance is 10 blinds, and the pot is 2 blinds, so no prediction of this base ends the pot.
const baseState = (aliceCount: number): FakeTableState => ({
  seats: [
    { seatKey: 1, player: ALICE, timeoutCount: aliceCount },
    { seatKey: 2, player: BOB, timeoutCount: 0 }
  ],
  balances: [
    [ALICE, 10n * BLIND],
    [BOB, 10n * BLIND]
  ],
  pot: 2n * BLIND,
  roundId: 3n,
  turn: { player: ALICE, gate1: 4, gate2: 9, deadlineS: DEADLINE_MS / 1000 }
});

const storedOf = <T>(key: string): Promise<T | undefined> => runInDurableObject(tableStub(), (_, state) => state.storage.get<T>(key));

describe('Timeout predictions of the table object', () => {
  let fake: FakeTonApi;
  let lastLt: bigint;
  let fixtures: TimeoutFixtures;

  const takeLt = (): bigint => {
    lastLt += 1n;

    return lastLt;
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

  const withPrediction = (state: StateMessage): boolean => state.prediction !== null;
  const withRemoved = (state: StateMessage): boolean => state.removedPredictions.length > 0;

  const setTable = (state: FakeTableState, version?: readonly [number, number, number]): void => {
    setTableGetters(fake, TABLE_RAW, state, version);
  };

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    lastLt = 10n;
    fixtures = timeoutFixtures(fake, takeLt);
    fake.blockTimeMs = FAKE_START_MS;
    fake.seqnos.set(MAINTAINER, 0);
    setTable(baseState(0));
    addTableTransaction(fake, TABLE_RAW, lastLt);
  });

  afterEach(() => {
    closeSockets();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('architecture#5 a first Timeout gives a state message with the prediction before the chain applies it, and the table copy keeps the old turn', async () => {
    const socket = await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    const state = await stateWhere(socket, withPrediction);
    const { prediction } = state;

    expect(prediction?.messages).toEqual([expect.objectContaining({ kind: 'timeout', roundId: '3', player: alice })]);
    expect(prediction?.table.seats.find((seat) => seat.player === alice)?.timeoutCount).toBe(1);
    expect(prediction?.table.turn?.player).toBe(bob);
    expect(state.table?.turn?.player).toBe(alice);
    expect(state.table?.seats.find((seat) => seat.player === alice)?.timeoutCount).toBe(0);
    expectNoDrawValues(prediction as NonNullable<typeof prediction>, '3');
  });

  test('architecture#6 a second Timeout in a row predicts the removal of the seat and the next player', async () => {
    // A third seat keeps the table at its minimum players after the removal of Alice.
    const aliceTwice = baseState(1);
    setTable({
      ...aliceTwice,
      seats: [...aliceTwice.seats, { seatKey: 3, player: CAROL, timeoutCount: 0 }],
      balances: [...aliceTwice.balances, [CAROL, 10n * BLIND]],
      pot: 3n * BLIND
    });
    const socket = await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    const { prediction } = await stateWhere(socket, withPrediction);

    expect(prediction?.table.seats.map((seat) => seat.player)).toEqual([bob, CAROL.toRawString()]);
    expect(prediction?.table.turn?.player).toBe(bob);
    expectNoDrawValues(prediction as NonNullable<typeof prediction>, '3');
  });

  test('architecture#1 a Timeout to an out-of-date table adds no predicted message', async () => {
    setTable(baseState(0), [0, 0, 5]);
    const socket = await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    await until(() => fake.sentBocs.length === 1);
    const states: StateMessage[] = [];
    collect(socket, states);

    expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toBeUndefined();
    expect(states.length).toBeGreaterThan(0);
    expect(states.map(({ prediction }) => prediction)).toEqual(states.map(() => null));
    expect(states.at(-1)?.maintainer.lastTimeout).toMatchObject({ state: 'sent' });
  });

  test('architecture#1 a Timeout to a table that is ready adds one predicted message', async () => {
    await openTableSocket(TABLE);
    await fixtures.fireDeadline();

    expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toEqual([
      expect.objectContaining({ kind: 'timeout', roundId: 3n, player: alice, endsRound: true })
    ]);
  });

  test('architecture#11 a predicted Timeout that the chain applies with success gives a null prediction field and a confirmed removed prediction', async () => {
    const socket = await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    await stateWhere(socket, withPrediction);
    fixtures.applyTimeout(0, { events: turnPassEvents({ roundId: 3n, player: ALICE, outcome: Outcome.Timeout, next: BOB, nextDeadlineS: NEXT_DEADLINE_MS / 1000 }) });
    await advanceBy(SEARCH_INTERVAL_MS, stubs());
    const state = await stateWhere(socket, withRemoved);

    expect(state.prediction).toBeNull();
    expect(state.removedPredictions).toEqual([
      { kind: 'timeout', hash: 'fake-hash-1', roundId: '3', player: alice, outcome: 'confirmed', reason: null, exitCode: null }
    ]);
    expect(state.table?.turn?.player).toBe(bob);
  });

  test('architecture#4 two reads at the same time remove the prediction one time', async () => {
    const socket = await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    await stateWhere(socket, withPrediction);
    fixtures.applyTimeout(0, { events: turnPassEvents({ roundId: 3n, player: ALICE, outcome: Outcome.Timeout, next: BOB, nextDeadlineS: NEXT_DEADLINE_MS / 1000 }) });
    await Promise.all([tableStub().wake(null), tableStub().wake(null)]);
    const state = await stateWhere(socket, withRemoved);

    expect(state.removedPredictions).toHaveLength(1);
    expect(await storedOf<RemovedEntry[]>(REMOVED_KEY)).toEqual([expect.objectContaining({ outcome: 'confirmed' })]);
  });

  // The count of failed Timeouts before a fold decides the reason of a failed Timeout. The fold counts
  // its own failed Timeout one time only (architecture.md, *Timeout scheduling*, **Failed Timeouts**).
  const failedTimeoutWithCountBefore = async (count: number): Promise<RemovedEntry | undefined> => {
    await openTableSocket(TABLE);
    await tableStub().wake(null);
    await runInDurableObject(tableStub(), (_, state) =>
      state.storage.put<FailedTimeouts>('failed', { roundId: 3n, count, lastExitCode: FAILED_EXIT_CODE })
    );
    await fixtures.fireDeadline();
    fixtures.applyTimeout(0, { exitCode: FAILED_EXIT_CODE });
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    return (await storedOf<RemovedEntry[]>(REMOVED_KEY))?.[0];
  };

  test('architecture#11 a failed Timeout after 1 earlier failure rolls back with its exit code, because the count before the fold is 1', async () => {
    expect(await failedTimeoutWithCountBefore(1)).toMatchObject({ outcome: 'rolledBack', reason: 'exitCode', exitCode: FAILED_EXIT_CODE });
    expect((await storedOf<FailedTimeouts>('failed'))?.count).toBe(2);
  });

  test('architecture#11 a failed Timeout after 2 earlier failures rolls back as Timeout failing, because the count before the fold is 2', async () => {
    expect(await failedTimeoutWithCountBefore(2)).toMatchObject({ outcome: 'rolledBack', reason: 'timeoutFailing', exitCode: null });
    expect((await storedOf<FailedTimeouts>('failed'))?.count).toBe(3);
  });

  describe('the rollback of a predicted Timeout', () => {
    const bodyOf = (cell: Cell): string => cell.toBoc().toString('base64');
    const recheckAtOf = async (): Promise<number> => (await storedOf<{ recheckAt: number }>('marker'))?.recheckAt as number;
    const removedOf = async (): Promise<RemovedEntry[]> => (await storedOf<RemovedEntry[]>(REMOVED_KEY)) ?? [];
    const predictionOf = async (socket: ClientSocket): Promise<NonNullable<StateMessage['prediction']>> => {
      const { prediction } = await stateWhere(socket, withPrediction);
      expectNoDrawValues(prediction as NonNullable<typeof prediction>, '3');

      return prediction as NonNullable<typeof prediction>;
    };
    // Bob is on the last seat and on turn: with Alice first, the predicted next player is Alice.
    const bobOnTurn = (): FakeTableState => ({ ...baseState(0), turn: { player: BOB, gate1: 4, gate2: 9, deadlineS: DEADLINE_MS / 1000 } });

    test('architecture#11 a Join that the chain applies before a predicted Timeout changes the next player and gives differs', async () => {
      setTable(bobOnTurn());
      const socket = await openTableSocket(TABLE);
      await fixtures.fireDeadline();
      expect((await predictionOf(socket)).table.turn?.player).toBe(alice);
      const bobBase = bobOnTurn();
      setTable({
        ...bobBase,
        seats: [...bobBase.seats, { seatKey: 3, player: CAROL, timeoutCount: 0 }],
        balances: [...bobBase.balances, [CAROL, 10n * BLIND]],
        roundId: 4n,
        turn: { player: CAROL, gate1: 4, gate2: 9, deadlineS: NEXT_DEADLINE_MS / 1000 }
      });
      fake.transactions.push({
        account: TABLE_RAW,
        hash: 'join-carol',
        lt: takeLt(),
        nowMs: 0,
        inMessageHash: 'join-carol-message',
        inMessage: { source: CAROL.toRawString(), body: bodyOf(Join.toCell(Join.create())) },
        events: [bodyOf(SeatAdded.toCell(SeatAdded.create({ seatKey: 3n, player: CAROL })))]
      });
      fixtures.applyTimeout(0, { events: turnPassEvents({ roundId: 3n, player: BOB, outcome: Outcome.Timeout, next: CAROL, nextDeadlineS: NEXT_DEADLINE_MS / 1000 }) });
      await advanceBy(SEARCH_INTERVAL_MS, stubs());

      expect((await stateWhere(socket, withRemoved)).removedPredictions.at(-1)).toMatchObject({ outcome: 'rolledBack', reason: 'differs' });
    });

    test('architecture#11 a predicted Timeout that fails with exit code 1100 gives exitCode 1100', async () => {
      const socket = await openTableSocket(TABLE);
      await fixtures.fireDeadline();
      await predictionOf(socket);
      fixtures.applyTimeout(0, { exitCode: FAILED_EXIT_CODE });
      await advanceBy(SEARCH_INTERVAL_MS, stubs());

      expect((await stateWhere(socket, withRemoved)).removedPredictions.at(-1)).toMatchObject({ outcome: 'rolledBack', reason: 'exitCode', exitCode: FAILED_EXIT_CODE });
    });

    test('architecture#11 a Shoot before a predicted Timeout changes the round with no RoundEnded of the Timeout and gives roundChanged', async () => {
      const socket = await openTableSocket(TABLE);
      await fixtures.fireDeadline();
      await predictionOf(socket);
      setTable({ ...baseState(0), roundId: 4n, turn: { player: BOB, gate1: 4, gate2: 9, deadlineS: NEXT_DEADLINE_MS / 1000 } });
      const ended = RoundEnded.create({ roundId: 3n, player: ALICE, outcome: Outcome.Win, hitCard: null, choice: null, bet: 0n, amount: 0n });
      const started = RoundStarted.create({ roundId: 4n, player: BOB, gate1: 3n, gate2: 11n });
      const upkeep = UpkeepState.create({ roundId: 4n, playerOnTurn: BOB, turnDeadline: BigInt(NEXT_DEADLINE_MS / 1000) });
      fake.transactions.push({
        account: TABLE_RAW,
        hash: 'shoot-alice',
        lt: takeLt(),
        nowMs: 0,
        inMessageHash: 'shoot-alice-message',
        inMessage: { source: ALICE.toRawString(), body: bodyOf(Pass.toCell(Pass.create())) },
        events: [RoundEnded.toCell(ended), RoundStarted.toCell(started), UpkeepState.toCell(upkeep)].map(bodyOf)
      });
      await advanceBy(SEARCH_INTERVAL_MS, stubs());

      expect((await stateWhere(socket, withRemoved)).removedPredictions.at(-1)).toMatchObject({ outcome: 'rolledBack', reason: 'roundChanged' });
    });

    test('architecture#11 a Timeout whose seqno advances with no table transaction gives messageExpired after the re-check time', async () => {
      const socket = await openTableSocket(TABLE);
      await fixtures.fireDeadline();
      await predictionOf(socket);
      fake.seqnos.set(MAINTAINER, 1);
      await advanceTo(await recheckAtOf(), stubs());
      // The alarm after the removal sends a new Timeout, so the first state message with the removal is the one to read.
      const states: StateMessage[] = [];
      await until(() => {
        collect(socket, states);

        return states.some(withRemoved);
      });
      const state = states.find(withRemoved) as StateMessage;

      expect(state.prediction).toBeNull();
      expect(state.removedPredictions.at(-1)).toMatchObject({ kind: 'timeout', hash: 'fake-hash-1', outcome: 'rolledBack', reason: 'messageExpired', exitCode: null });
    });

    test('architecture#11 a dropped Timeout signed again keeps the prediction with the hash of the new message and no removed prediction', async () => {
      const socket = await openTableSocket(TABLE);
      await fixtures.fireDeadline();
      await predictionOf(socket);
      await advanceTo(await recheckAtOf(), stubs());
      await until(() => fake.sentBocs.length === 2);

      expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toEqual([expect.objectContaining({ kind: 'timeout', hash: 'fake-hash-2', roundId: 3n })]);
      expect(await removedOf()).toEqual([]);
      expect((await stateWhere(socket, withPrediction)).removedPredictions).toEqual([]);
    });

    test('architecture#11 the third failed Timeout of one round id gives timeoutFailing', async () => {
      const socket = await openTableSocket(TABLE);
      await fixtures.failThreeTimeouts();
      await stateWhere(socket, withRemoved);

      expect((await removedOf()).map(({ reason }) => reason)).toEqual(['exitCode', 'exitCode', 'timeoutFailing']);
    });

    test('architecture#11 two browsers of one table get the same removed prediction', async () => {
      const [first, second] = [await openTableSocket(TABLE), await openTableSocket(TABLE)] as [ClientSocket, ClientSocket];
      await fixtures.fireDeadline();
      await predictionOf(first);
      fixtures.applyTimeout(0, { exitCode: FAILED_EXIT_CODE });
      await advanceBy(SEARCH_INTERVAL_MS, stubs());
      const [stateFirst, stateSecond] = [await stateWhere(first, withRemoved), await stateWhere(second, withRemoved)];

      expect(stateFirst.removedPredictions).toHaveLength(1);
      expect(stateSecond.removedPredictions).toEqual(stateFirst.removedPredictions);
    });
  });

  test('architecture#1 a refresh that folds a new round during the send wait leaves no Timeout prediction of the old round, and the send still happens', async () => {
    const socket = await openTableSocket(TABLE);
    const release = fake.holdNextRequest('/api/v3/message');
    const fired = fixtures.fireDeadline();
    // The wallet object holds the send. The round of the stored copy still is 3.
    await until(() => fake.requests.some(({ path }) => path === '/api/v3/message'));
    setTable({ ...baseState(0), roundId: 4n, turn: { player: BOB, gate1: 4, gate2: 9, deadlineS: NEXT_DEADLINE_MS / 1000 } });
    const bodyOf = (cell: Cell): string => cell.toBoc().toString('base64');
    const ended = RoundEnded.create({ roundId: 3n, player: ALICE, outcome: Outcome.Win, hitCard: null, choice: null, bet: 0n, amount: 0n });
    const started = RoundStarted.create({ roundId: 4n, player: BOB, gate1: 3n, gate2: 11n });
    const upkeep = UpkeepState.create({ roundId: 4n, playerOnTurn: BOB, turnDeadline: BigInt(NEXT_DEADLINE_MS / 1000) });
    fake.transactions.push({
      account: TABLE_RAW,
      hash: 'shoot-alice',
      lt: takeLt(),
      nowMs: 0,
      inMessageHash: 'shoot-alice-message',
      inMessage: { source: ALICE.toRawString(), body: bodyOf(Pass.toCell(Pass.create())) },
      events: [RoundEnded.toCell(ended), RoundStarted.toCell(started), UpkeepState.toCell(upkeep)].map(bodyOf)
    });
    await tableStub().wake(null);
    release();
    await fired;
    await until(() => fake.sentBocs.length === 1);
    const states: StateMessage[] = [];
    collect(socket, states);

    expect(states.at(-1)?.table?.turn?.player).toBe(bob);
    expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toBeFalsy();
    expect(states.every(({ prediction }) => prediction === null)).toBe(true);
    expect(await storedOf('marker')).toMatchObject({ hash: 'fake-hash-1', roundId: 3n });
  });

  test('architecture#1 a failure of the prediction step after the send keeps the marker, adds no retry and sends no second Timeout', async () => {
    const failing = vi.spyOn(PredictionStore.prototype, 'addTimeout').mockRejectedValue(new Error('storage fault'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await openTableSocket(TABLE);
    await fixtures.fireDeadline();
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(failing).toHaveBeenCalled();
    expect(fake.sentBocs).toHaveLength(1);
    expect(await storedOf('marker')).toMatchObject({ hash: 'fake-hash-1', roundId: 3n });
    expect(await storedOf('retry')).toBeUndefined();
  });

  test('architecture#4 a read that sees an older block time keeps the stored block time', async () => {
    fake.blockTimeMs = FAKE_START_MS + 20_000;
    await tableStub().wake(null);
    fake.blockTimeMs = FAKE_START_MS + 10_000;
    await tableStub().wake(null);

    expect(await storedOf<number>('blockTime')).toBe(FAKE_START_MS + 20_000);
  });

  describe('the prediction store', () => {
    const input = { hash: 'first', roundId: 3n, player: alice, sentAt: 1_000 };
    const inStore = <T>(use: (store: PredictionStore) => Promise<T>): Promise<T> =>
      runInDurableObject(tableStub(), (_, state) => use(new PredictionStore(state.storage)));

    test('architecture#1 a Timeout for a round id that has an entry keeps the values of the entry and takes the new hash', async () => {
      await inStore((store) => store.addTimeout(input));
      await inStore((store) => store.addTimeout({ ...input, hash: 'second', sentAt: 9_000 }));

      expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toEqual([
        { kind: 'timeout', hash: 'second', roundId: 3n, player: alice, sentAt: 1_000, endsRound: true, shown: null }
      ]);
    });

    test('architecture#1 a Timeout for a different round id adds a second entry', async () => {
      await inStore((store) => store.addTimeout(input));
      await inStore((store) => store.addTimeout({ ...input, hash: 'second', roundId: 4n }));

      expect((await storedOf<PredictedEntry[]>(PREDICTED_KEY))?.map(({ hash }) => hash)).toEqual(['first', 'second']);
    });

    test('architecture#11 an expired Timeout leaves the list as rolled back with the reason messageExpired, and a second removal finds nothing', async () => {
      await inStore((store) => store.addTimeout(input));

      expect(await inStore((store) => store.removeTimeout(3n, 'messageExpired'))).toBe(true);
      expect(await inStore((store) => store.removeTimeout(3n, 'messageExpired'))).toBe(false);
      expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toEqual([]);
      expect(await storedOf<RemovedEntry[]>(REMOVED_KEY)).toEqual([
        { kind: 'timeout', hash: 'first', roundId: 3n, player: alice, outcome: 'rolledBack', reason: 'messageExpired', exitCode: null }
      ]);
    });
  });

  // This test runs last: after `abortAllDurableObjects`, the first alarm of the next test never ends.
  test('architecture#11 a prediction survives a new instance of the table object', async () => {
    await tableStub().wake(null);
    await fixtures.fireDeadline();
    await abortAllDurableObjects();
    fixtures.applyTimeout(0, { events: turnPassEvents({ roundId: 3n, player: ALICE, outcome: Outcome.Timeout, next: BOB, nextDeadlineS: NEXT_DEADLINE_MS / 1000 }) });
    await advanceBy(SEARCH_INTERVAL_MS, stubs());

    expect(await storedOf<PredictedEntry[]>(PREDICTED_KEY)).toEqual([]);
    expect(await storedOf<RemovedEntry[]>(REMOVED_KEY)).toEqual([expect.objectContaining({ kind: 'timeout', outcome: 'confirmed' })]);
  });
});
