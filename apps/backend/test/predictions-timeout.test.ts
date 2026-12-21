// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Outcome, SeatRemovedReason } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { abortAllDurableObjects, reset, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PREDICTED_KEY, PredictionStore, REMOVED_KEY } from '../src/prediction-store';
import { advanceBy, FAKE_START_MS, useFakeClock } from './fake-clock';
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
