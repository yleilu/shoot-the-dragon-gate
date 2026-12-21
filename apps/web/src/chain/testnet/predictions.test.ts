import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { UNIT } from '../../game/format';
import { START_MS, TABLE_A, helloAddresses, lastSocket, openConsoleChannel, predictionField, removedPrediction, startTestnetChain, stateMessage, tableState } from './test-support';
import type { TestnetTestChain } from './test-support';
import { playedRound } from './fake-events';
import type { TableView } from '../types';

const tableOf = ({ chain }: TestnetTestChain): TableView => {
  const table = chain.snapshot().tables.find((view) => view.address === TABLE_A);
  if (table === undefined) {
    throw new Error('The snapshot has no table A');
  }

  return table;
};

const openTable = async () => {
  const testnet = await startTestnetChain();
  openConsoleChannel(testnet);
  const [alice = '', bob = ''] = helloAddresses(testnet);
  const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
  socket.openWith();

  return { testnet, socket, alice, bob };
};

describe('testnet chain connection, predictions', () => {
  test('demo#predictions a state message with a prediction gives the predicted seats, balances, pot and turn, and keeps the confirmed values', async () => {
    const { testnet, socket, alice, bob } = await openTable();
    const seat = (player: string, seatKey: number) => ({ seatKey, player, paid: true, pendingSkip: false, timeoutCount: 0 });
    const confirmed = tableState({
      seats: [seat(alice, 1), seat(bob, 2)],
      balances: [{ player: alice, balance: '5000000000' }],
      pot: '3000000000',
      turn: { seatKey: 1, player: alice, gate1: 3, gate2: 9, deadline: START_MS + 30_000 },
    });
    const predicted = tableState({
      seats: [seat(bob, 2)],
      balances: [{ player: bob, balance: '7000000000' }],
      pot: '4000000000',
      turn: null,
    });

    socket.receive(
      stateMessage({
        table: confirmed,
        prediction: predictionField({
          table: { ...predicted, turn: { seatKey: 2, player: bob, gate1: null, gate2: null, deadline: null } },
          messages: [{ kind: 'timeout', hash: 'h1', roundId: '1', player: alice, sentAt: START_MS + 1999, endsRound: true }],
        }),
      }),
    );

    const view = tableOf(testnet);
    expect(view.turn).toEqual({ seatKey: 1, player: 'Alice', gate1: 3, gate2: 9, deadline: (START_MS + 30_000) / 1e3 });
    expect(view.seats.map(({ player }) => player)).toEqual(['Alice', 'Bob']);
    expect(view.pot).toBe(3n * UNIT);
    expect(view.prediction).not.toBeNull();
    expect(view.prediction?.seats.map(({ player }) => player)).toEqual(['Bob']);
    expect(view.prediction?.balances).toEqual(new Map([[bob, 7n * UNIT]]));
    expect(view.prediction?.pot).toBe(4n * UNIT);
    expect(view.prediction?.turn).toEqual({ seatKey: 2, player: 'Bob' });
    expect(view.prediction?.messages).toEqual([
      { kind: 'timeout', hash: 'h1', roundId: 1n, player: 'Alice', sentAt: Math.floor((START_MS + 1999) / 1e3), endsRound: true },
    ]);
  });

  test('demo#predictions a predicted message keeps its endsRound', async () => {
    const { testnet, socket, alice, bob } = await openTable();

    socket.receive(
      stateMessage({
        prediction: predictionField({
          messages: [
            { kind: 'leave', hash: 'h1', roundId: '1', player: alice, sentAt: START_MS, endsRound: false },
            { kind: 'timeout', hash: 'h2', roundId: '1', player: bob, sentAt: START_MS, endsRound: true },
          ],
        }),
      }),
    );

    expect(tableOf(testnet).prediction?.messages.map(({ kind, endsRound }) => ({ kind, endsRound }))).toEqual([
      { kind: 'leave', endsRound: false },
      { kind: 'timeout', endsRound: true },
    ]);
  });

  test('demo#predictions a state message with no prediction gives prediction null', async () => {
    const { testnet, socket } = await openTable();

    socket.receive(stateMessage({ prediction: predictionField() }));
    const withPrediction = tableOf(testnet).prediction;
    socket.receive(stateMessage());

    expect(withPrediction).not.toBeNull();
    expect(tableOf(testnet).prediction).toBeNull();
    expect(tableOf(testnet).rollbacks).toEqual([]);
  });

  test('demo#predictions the same removed prediction in two state messages gives one rollback', async () => {
    const { testnet, socket } = await openTable();
    const removed = removedPrediction();

    socket.receive(stateMessage({ removedPredictions: [removed] }));
    socket.receive(stateMessage({ removedPredictions: [removed, removedPrediction({ hash: 'removed-2', kind: 'leave', reason: 'differs', exitCode: null })] }));

    expect(tableOf(testnet).rollbacks.map(({ hash, kind, reason, exitCode, order }) => ({ hash, kind, reason, exitCode, order }))).toEqual([
      { hash: 'removed-2', kind: 'leave', reason: 'differs', exitCode: null, order: 2 },
      { hash: 'removed-1', kind: 'timeout', reason: 'exitCode', exitCode: 1304, order: 1 },
    ]);
  });

  test('demo#predictions a removed prediction with the outcome confirmed gives no rollback', async () => {
    const { testnet, socket } = await openTable();

    socket.receive(stateMessage({ removedPredictions: [removedPrediction({ outcome: 'confirmed', reason: null, exitCode: null })] }));
    const confirmedOnly = tableOf(testnet).rollbacks;
    socket.receive(stateMessage({ removedPredictions: [removedPrediction({ hash: 'removed-2' })] }));

    expect(confirmedOnly).toEqual([]);
    expect(tableOf(testnet).rollbacks.map(({ hash }) => hash)).toEqual(['removed-2']);
  });

  test('demo#predictions the removed predictions of the first state message are initial, a later one holds the seq of the newest history entry', async () => {
    const { testnet, socket, alice } = await openTable();
    const round = playedRound({ lt: 10, roundId: 2, player: alice, gate1: 1, gate2: 12, hitCard: 5, bet: UNIT });

    socket.receive(stateMessage({ events: round, removedPredictions: [removedPrediction()] }));
    socket.receive(stateMessage({ events: round, removedPredictions: [removedPrediction(), removedPrediction({ hash: 'removed-2' })] }));

    expect(tableOf(testnet).rollbacks.map(({ hash, initial, afterSeq }) => ({ hash, initial, afterSeq }))).toEqual([
      { hash: 'removed-2', initial: false, afterSeq: 1 },
      { hash: 'removed-1', initial: true, afterSeq: 0 },
    ]);
  });

  test('demo#predictions no source file imports the prediction rules of the backend', async () => {
    const root = new URL('../../', import.meta.url).pathname;
    const files = [...new Glob('**/*.{ts,tsx}').scanSync(root)].filter((file) => !file.endsWith('.test.ts'));
    const offenders = await Promise.all(files.map(async (file) => ((await Bun.file(`${root}${file}`).text()).includes('prediction-rules') ? file : null)));

    expect(files.length).toBeGreaterThan(50);
    expect(offenders.filter((file) => file !== null)).toEqual([]);
  });
});
