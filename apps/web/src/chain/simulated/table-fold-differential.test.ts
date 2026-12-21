import { describe, expect, test } from 'bun:test';
import type { Transaction } from '@ton/core';
import { UNIT } from '../../game/format';
import {
  EMPTY_COPY,
  foldTransactions,
  tableCopyOf,
  tableTransactionOf,
} from '../../../../backend/src/table-fold';
import type { TableCopy, TableTransaction } from '../../../../backend/src/table-fold';
import { expectOk, startTestChain, testTableOf, tickAt } from './support';
import type { TestChain } from './support';

// A differential test of the fold of the backend (architecture.md, *Table object*): each step of a
// game on @ton/sandbox runs the real contract. The test folds the real events of each new table
// transaction into the copy, and checks that the copy equals the copy from the real getters.

// Each card that the game draws, in draw order. Rank = value % 13.
const QUEUE = [
  2, 8, 4, // Bob: gates 3 and 9, hit 5: a win that ends the pot.
  1, 9, // Alice: gates 2 and 10, then a Pass.
  0, 14, // Carol: gates A and 2, adjacent: the round ends with no move.
  3, 10, // Bob: gates 4 and J, then a Pass.
  5, 11, // Alice: gates 6 and Q, then the first Timeout.
  16, 22, // Carol: gates 4 and 10, then a Pass.
  17, 24, // Bob: gates 5 and Q, then a Pass.
  18, 25, // Alice: gates 6 and K, then the second Timeout: the seat is removed.
  6, 12, // Carol: gates 7 and K, then a Leave on turn.
  7, 23, // Dave: pays his only blind, gates 8 and J, then a Pass with a balance of 0.
  13, 20, // Bob: gates A and 8, then a Pass. Then the turn of Dave is skipped.
  26, 33, // Bob: gates A and 8, then a Pass. Then the turn start removes the seat of Dave.
];

// The bodies of the external out messages of a sandbox transaction, in the order of the sends.
const tableTransactionOfSandbox = (transaction: Transaction): TableTransaction =>
  tableTransactionOf({
    lt: transaction.lt,
    events: transaction.outMessages
      .values()
      .flatMap(({ info, body }) => (info.type === 'external-out' ? [{ createdLt: info.createdLt, body }] : []))
      .sort((a, b) => (a.createdLt < b.createdLt ? -1 : 1))
      .map(({ body }) => body.toBoc().toString('base64')),
  });

// The name of an event, with its outcome or its reason, for example `RoundEnded:6`.
const kindOf = (event: TableTransaction['events'][number]): string => {
  if ('outcome' in event) {
    return `${event.$}:${event.outcome}`;
  }

  return 'reason' in event ? `${event.$}:${event.reason}` : event.$;
};

const copyFromGetters = async ({ world }: TestChain, lastLt: bigint): Promise<TableCopy> => {
  const table = world.testTable;
  const [seats, balances, ledger, round] = await Promise.all([
    table.getSeats(),
    table.getBalances(),
    table.getLedger(),
    table.getRound(),
  ]);

  return tableCopyOf({ seats, balances, ledger, round }, lastLt);
};

describe('fold of the table events against the getters', () => {
  test('architecture#4 after each step of a game on the sandbox, the fold of the real events equals the copy from the real getters', async () => {
    const started = await startTestChain();
    const { chain, world } = started;
    const tableAddress = world.testTable.address;
    const { address } = testTableOf(chain);
    const kinds: string[] = [];
    const newTransactions = async (afterLt: bigint): Promise<TableTransaction[]> =>
      (await world.blockchain.getTransactions(tableAddress))
        .filter(({ lt }) => lt > afterLt)
        .map(tableTransactionOfSandbox);
    // The highest lt of the table transactions on the sandbox: the lt of the getter state.
    const highestLt = async (): Promise<bigint> =>
      (await world.blockchain.getTransactions(tableAddress)).reduce((last, { lt }) => (lt > last ? lt : last), 0n);
    const firstLt = await highestLt();
    let copy = await copyFromGetters(started, firstLt);

    expect(copy).toEqual({ ...EMPTY_COPY, lastLt: firstLt });

    const step = async (name: string, act: () => Promise<unknown>): Promise<void> => {
      await act();
      const transactions = await newTransactions(copy.lastLt);
      kinds.push(...transactions.flatMap(({ events }) => events.map(kindOf)));
      copy = foldTransactions(copy, transactions);

      // The fold has the exact next seat key. The getters give a lower bound of it.
      const { nextSeatKey: foldedNextSeatKey, ...foldedCopy } = copy;
      const { nextSeatKey: boundNextSeatKey, ...getterCopy } = await copyFromGetters(started, await highestLt());

      expect({ name, copy: foldedCopy }).toEqual({ name, copy: getterCopy });
      expect({ name, atOrAboveBound: foldedNextSeatKey >= boundNextSeatKey }).toEqual({ name, atOrAboveBound: true });
    };
    const ok = (name: string, act: () => Promise<Parameters<typeof expectOk>[1]>) =>
      step(name, async () => expectOk(name, await act()));
    const timeout = (name: string) =>
      step(name, async () => {
        const { turn } = testTableOf(chain);
        if (turn === null) {
          throw new Error(`${name}: the table has no turn`);
        }

        await tickAt(started, turn.deadline * 1e3);
      });

    await ok('Bob deposit', () => chain.deposit('Bob', address, 50n * UNIT));
    await ok('Alice deposit', () => chain.deposit('Alice', address, 50n * UNIT));
    await ok('Carol deposit', () => chain.deposit('Carol', address, 50n * UNIT));
    await ok('SetNextCards', () => chain.testControls.setNextCards(address, QUEUE));
    await ok('Bob join', () => chain.join('Bob', address));
    await ok('Alice join', () => chain.join('Alice', address));
    await ok('Carol join', () => chain.join('Carol', address));
    await ok('Bob shoot', () => chain.shoot('Bob', address, UNIT, null));
    await ok('Alice pass', () => chain.pass('Alice', address));
    await ok('Bob pass', () => chain.pass('Bob', address));
    await timeout('Alice first Timeout');
    await ok('Carol pass', () => chain.pass('Carol', address));
    await ok('Bob pass again', () => chain.pass('Bob', address));
    await timeout('Alice second Timeout');
    await ok('Carol leave on turn', () => chain.leave('Carol', address));
    await ok('Dave deposit of one blind', () => chain.deposit('Dave', address, UNIT));
    await ok('Dave join', () => chain.join('Dave', address));
    await ok('Dave pass', () => chain.pass('Dave', address));
    await ok('Bob pass before the skip of Dave', () => chain.pass('Bob', address));
    await ok('Bob pass before the removal of Dave', () => chain.pass('Bob', address));

    // The game covered each case of the fold. Outcome 0 is Adjacent, 1 Win, 5 Pass, 6 Timeout, 7 Leave.
    // SeatRemoved reason 0 is Leave, 1 is ShortTurn and 2 is Timeout.
    expect(kinds).toEqual(
      expect.arrayContaining([
        'SeatAdded',
        'PotEnded',
        'RoundEnded:1',
        'RoundEnded:5',
        'RoundEnded:0',
        'RoundEnded:6',
        'SeatRemoved:2',
        'RoundEnded:7',
        'SeatRemoved:0',
        'TurnSkipped',
        'SeatRemoved:1',
      ]),
    );
    expect(copy.seats.map(({ seatKey }) => seatKey)).toEqual([1]);
  });
});
