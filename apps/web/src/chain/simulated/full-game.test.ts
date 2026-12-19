import { describe, expect, test } from 'bun:test';
import { UNIT } from '../../game/format';
import type { TableView } from '../types';
import type { SimulatedChain } from './chain';
import type { SimulatedWorld } from './start';
import { expectOk, playerOf, seatTwo, startTestChain, tableBalanceOf, testTableOf, tickAt } from './support';

// Each card that the game draws, in draw order (principle 5). Value v is rank v % 13 of suit
// floor(v / 13): 2 = 3♠, 8 = 9♠, 4 = 5♠, 1 = 2♠, 9 = 10♠, 3 = 4♠, 10 = J♠, 23 = J♥, 5 = 6♠,
// 11 = Q♠, 14 = 2♥, 20 = 8♥, 15 = 3♥, 21 = 9♥.
const QUEUE = [2, 8, 4, 1, 9, 3, 10, 23, 5, 11, 14, 20, 15, 21];

// Alice and Bob each deposit 50.
const ACCEPTED_TOTAL = 100n * UNIT;

/**
 * The money equation of `contracts/table.md` *Ledger*, read from `get_ledger` and `get_balances`.
 * The pot and the deposits also tie the getters to the snapshot of the chain connection.
 */
const expectLedgerHolds = async (world: SimulatedWorld, chain: SimulatedChain): Promise<void> => {
  const { pot, acceptedTotal, withdrawnTotal } = await world.testTable.getLedger();
  const balances = await world.testTable.getBalances();
  const sum = balances.values().reduce((total, balance) => total + balance, 0n);

  expect(acceptedTotal).toBe(ACCEPTED_TOTAL);
  expect(pot).toBe(testTableOf(chain).pot);
  expect(sum + pot).toBe(acceptedTotal - withdrawnTotal);
};

const turnOf = (table: TableView): NonNullable<TableView['turn']> => {
  const { turn } = table;
  if (turn === null) {
    throw new Error('The table has no turn');
  }

  return turn;
};

describe('full game on the sandbox', () => {
  test('demo#2 a full game on @ton/sandbox with the code of the Acton build', async () => {
    const started = await startTestChain();
    const { chain, world } = started;

    // Alice and Bob deposit 50, Bob joins, then Alice joins: Bob pays the pot blind.
    const address = await seatTwo(chain, { queue: QUEUE });
    await expectLedgerHolds(world, chain);
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Bob', gate1: 2, gate2: 8 });
    expect(tableBalanceOf(chain, 'Bob')).toBe(49n * UNIT);
    expect(testTableOf(chain).pot).toBe(UNIT);

    // Bob shoots 1 and wins: 5♠ is between 3♠ and 9♠. The pot check ends the pot.
    expectOk('Bob shoot', await chain.shoot('Bob', address, UNIT, null));
    await expectLedgerHolds(world, chain);
    expect(testTableOf(chain).history[0]).toMatchObject({ player: 'Bob', hitCard: 4, outcome: 'win', amount: UNIT });
    expect(tableBalanceOf(chain, 'Bob')).toBe(50n * UNIT);
    expect(testTableOf(chain)).toMatchObject({ pot: UNIT, potNumber: 2 });
    expect(tableBalanceOf(chain, 'Alice')).toBe(49n * UNIT);
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Alice', gate1: 1, gate2: 9 });

    // Alice passes on 2♠ 10♠: no money moves.
    expectOk('Alice pass', await chain.pass('Alice', address));
    await expectLedgerHolds(world, chain);
    expect(testTableOf(chain).history[0]).toMatchObject({ player: 'Alice', outcome: 'pass', amount: 0n });
    expect(tableBalanceOf(chain, 'Alice')).toBe(49n * UNIT);
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Bob', gate1: 3, gate2: 10 });
    expect(tableBalanceOf(chain, 'Bob')).toBe(49n * UNIT);
    expect(testTableOf(chain).pot).toBe(2n * UNIT);

    // Bob shoots 1 on 4♠ J♠ and hits the post J♥: Bob loses 2× the bet.
    expectOk('Bob shoot', await chain.shoot('Bob', address, UNIT, null));
    await expectLedgerHolds(world, chain);
    expect(testTableOf(chain).history[0]).toMatchObject({
      player: 'Bob',
      hitCard: 23,
      outcome: 'post',
      amount: -2n * UNIT,
    });
    expect(tableBalanceOf(chain, 'Bob')).toBe(47n * UNIT);
    expect(testTableOf(chain).pot).toBe(4n * UNIT);
    const aliceTurn = turnOf(testTableOf(chain));
    expect(aliceTurn).toMatchObject({ player: 'Alice', gate1: 5, gate2: 11 });

    // Alice does not act on 6♠ Q♠. The maintainer sends a Timeout at the deadline.
    const { roundId } = testTableOf(chain);
    await tickAt(started, aliceTurn.deadline * 1e3);
    await expectLedgerHolds(world, chain);
    expect(chain.messageLog().at(-1)).toMatchObject({ from: 'maintainer', op: 'Timeout', roundId, ok: true });
    expect(testTableOf(chain).history[0]).toMatchObject({ roundId, player: 'Alice', outcome: 'timeout', amount: 0n });
    expect(testTableOf(chain).seats).toContainEqual(expect.objectContaining({ player: 'Alice', timeoutCount: 1 }));
    expect(tableBalanceOf(chain, 'Alice')).toBe(49n * UNIT);
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Bob', gate1: 14, gate2: 20 });

    // Bob passes on 2♥ 8♥.
    expectOk('Bob pass', await chain.pass('Bob', address));
    await expectLedgerHolds(world, chain);
    expect(testTableOf(chain).history[0]).toMatchObject({ player: 'Bob', outcome: 'pass', amount: 0n });
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Alice', gate1: 15, gate2: 21 });

    // Alice is on turn on 3♥ 9♥ and leaves: a Pass, then a Leave. 1 seated player stays, fewer
    // than the minimum of 2, so no turn starts.
    expectOk('Alice leave', await chain.leave('Alice', address));
    await expectLedgerHolds(world, chain);
    const afterLeave = testTableOf(chain);
    expect(afterLeave.history[0]).toMatchObject({ player: 'Alice', outcome: 'leave', amount: 0n });
    expect(tableBalanceOf(chain, 'Alice')).toBe(49n * UNIT);
    expect(afterLeave.pot).toBe(4n * UNIT);
    expect(afterLeave.seats.map(({ player }) => player)).toEqual(['Bob']);
    expect(afterLeave.turn).toBeNull();

    // Alice withdraws her full table balance.
    const walletBefore = playerOf(chain, 'Alice').dgs;
    expectOk('Alice withdraw', await chain.withdraw('Alice', address, 49n * UNIT));
    await expectLedgerHolds(world, chain);
    expect(tableBalanceOf(chain, 'Alice')).toBe(0n);
    expect(playerOf(chain, 'Alice').dgs).toBe(walletBefore + 49n * UNIT);
    expect(tableBalanceOf(chain, 'Bob')).toBe(47n * UNIT);
    expect(testTableOf(chain).pot).toBe(4n * UNIT);
  });
});
