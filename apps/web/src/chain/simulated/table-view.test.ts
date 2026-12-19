import { describe, expect, test } from 'bun:test';
import { Address } from '@ton/core';
import { gameTable } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { cardsIn, fullShoe } from '../../game/shoe-copy';
import type { TableView } from '../types';
import { seatTwo, startTestChain, testTableOf } from './support';
import { foldEvents } from './table-view';

const BOB = new Address(0, Buffer.alloc(32, 1));
const NAMES = new Map([[BOB.toRawString(), 'Bob']]);

/** A table view of a 1-deck table with Bob on turn in round 3 with the gates 2 and 8. */
const createTableView = (overrides: Partial<TableView> = {}): TableView => ({
  address: '0:00',
  isTestTable: true,
  label: 'Test table',
  config: { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6, version: '0.1.0' },
  compatible: true,
  seats: [],
  balances: new Map(),
  pot: UNIT,
  potNumber: 1,
  lastPotChange: null,
  roundId: 3n,
  turn: { seatKey: 1, player: 'Bob', gate1: 2, gate2: 8, deadline: 0 },
  history: [],
  shoeCopy: fullShoe(1),
  cardsLeft: 50,
  queueCopy: [],
  lastTimeout: null,
  ...overrides,
});

const timeoutEnded = gameTable.RoundEnded.create({
  roundId: 3n,
  player: BOB,
  outcome: gameTable.Outcome.Timeout,
  hitCard: null,
  choice: null,
  bet: 0n,
  amount: 0n,
});

describe('table view', () => {
  test('demo#2 a Shoot adds one history entry with the outcome', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 21, 1, 9] });

    expect(await chain.shoot('Bob', address, UNIT, null)).toEqual({ ok: true });

    const { history, roundId } = testTableOf(chain);
    expect(history).toEqual([
      {
        roundId: roundId - 1n,
        player: 'Bob',
        gate1: 2,
        gate2: 8,
        hitCard: 21,
        choice: null,
        bet: UNIT,
        outcome: 'post',
        amount: -2n * UNIT,
        seatRemoved: false,
      },
    ]);
  });

  test('demo#4 the shoe copy counts equal cardsLeft after each round', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 4, 1, 9, 3, 10, 12, 15, 22] });
    const expectCopyMatches = (): void => {
      const { shoeCopy, cardsLeft } = testTableOf(chain);
      expect(cardsIn(shoeCopy)).toBe(cardsLeft);
    };

    expect(await chain.shoot('Bob', address, UNIT, null)).toEqual({ ok: true });
    expectCopyMatches();
    expect(await chain.pass('Alice', address)).toEqual({ ok: true });
    expectCopyMatches();
    expect(await chain.shoot('Bob', address, UNIT, null)).toEqual({ ok: true });
    expectCopyMatches();

    expect(testTableOf(chain).history.map(({ outcome }) => outcome)).toEqual(['lose', 'pass', 'win']);
  });

  test('demo#4 the queue copy loses its first card for each drawn card', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 21, 1, 9] });

    expect(testTableOf(chain).queueCopy).toEqual([21, 1, 9]);
    expect(await chain.shoot('Bob', address, UNIT, null)).toEqual({ ok: true });

    expect(testTableOf(chain).queueCopy).toEqual([]);
  });

  test('demo#2 round#6 a Timeout with a seat removal in the same message marks the history entry', () => {
    const removed = gameTable.SeatRemoved.create({ player: BOB, reason: gameTable.SeatRemovedReason.Timeout });

    const { history } = foldEvents(createTableView(), [timeoutEnded, removed], NAMES);

    expect(history).toMatchObject([{ roundId: 3n, player: 'Bob', gate1: 2, gate2: 8, outcome: 'timeout', seatRemoved: true }]);
  });

  test('demo#2 round#6 a Timeout with no seat removal for the timeout leaves the seat mark off', () => {
    const left = gameTable.SeatRemoved.create({ player: BOB, reason: gameTable.SeatRemovedReason.Leave });

    const { history } = foldEvents(createTableView(), [timeoutEnded, left], NAMES);

    expect(history).toMatchObject([{ outcome: 'timeout', seatRemoved: false }]);
  });

  test('demo#1 a pot end adds 1 to the pot number and a pot change keeps the difference', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 4, 1, 9, 3, 10] });
    const before = testTableOf(chain);

    expect(await chain.shoot('Bob', address, UNIT, null)).toEqual({ ok: true });
    const afterWin = testTableOf(chain);
    expect(await chain.pass('Alice', address)).toEqual({ ok: true });

    expect(before.potNumber).toBe(1);
    expect(afterWin.history.map(({ outcome, amount }) => ({ outcome, amount }))).toEqual([{ outcome: 'win', amount: UNIT }]);
    expect(afterWin.potNumber).toBe(2);
    const { pot, potNumber, lastPotChange } = testTableOf(chain);
    expect(pot).toBe(2n * UNIT);
    expect(potNumber).toBe(2);
    expect(lastPotChange).toBe(UNIT);
  });
});
