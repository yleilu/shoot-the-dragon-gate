import { describe, expect, test } from 'bun:test';
import { UNIT } from '../../game/format';
import { playerOf, seatTwo, startTestChain, tableBalanceOf, testTableOf } from './support';

describe('player actions', () => {
  test('demo#1 a deposit adds the amount to the player balance in the table', async () => {
    const { chain } = await startTestChain();
    const { address } = testTableOf(chain);

    const result = await chain.deposit('Alice', address, 50n * UNIT);

    expect(result).toEqual({ ok: true });
    expect(testTableOf(chain).balances.get(playerOf(chain, 'Alice').address)).toBe(50n * UNIT);
    expect(playerOf(chain, 'Alice').dgs).toBe(150n * UNIT);
    expect(chain.messageLog().at(-1)).toMatchObject({ from: 'Alice', op: 'AskToTransfer', ok: true });
  });

  test('demo#1 two joins start the turn of the first seat', async () => {
    const { chain } = await startTestChain();

    const address = await seatTwo(chain, { queue: [2, 8] });

    const table = testTableOf(chain);
    expect(table.turn).toMatchObject({ player: 'Bob', gate1: 2, gate2: 8 });
    expect(table.pot).toBe(UNIT);
    expect(table.seats.map(({ player, paid }) => ({ player, paid }))).toEqual([
      { player: 'Bob', paid: true },
      { player: 'Alice', paid: false },
    ]);
    expect(chain.messageLog().at(-1)).toMatchObject({ from: 'Alice', to: address, op: 'Join', ok: true });
  });

  test('demo#1 a refused action gives the exit code and its name', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8] });

    const result = await chain.pass('Alice', address);

    expect(result).toEqual({ ok: false, exitCode: 1301, name: 'NotOnTurn' });
    expect(chain.messageLog().at(-1)).toMatchObject({ from: 'Alice', op: 'Pass', ok: false });
  });

  test('demo#2 a Pass, a Leave and a Withdraw move no other balance', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 1, 9, 3, 10] });
    const bobBalance = 49n * UNIT;

    expect(await chain.pass('Bob', address)).toEqual({ ok: true });
    expect(tableBalanceOf(chain, 'Bob')).toBe(bobBalance);
    expect(await chain.pass('Alice', address)).toEqual({ ok: true });
    expect(tableBalanceOf(chain, 'Bob')).toBe(bobBalance);
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Bob' });
    expect(await chain.leave('Alice', address)).toEqual({ ok: true });
    expect(tableBalanceOf(chain, 'Bob')).toBe(bobBalance);
    const aliceBalance = tableBalanceOf(chain, 'Alice');
    const walletBefore = playerOf(chain, 'Alice').dgs;
    expect(await chain.withdraw('Alice', address, aliceBalance)).toEqual({ ok: true });

    expect(tableBalanceOf(chain, 'Alice')).toBe(0n);
    expect(playerOf(chain, 'Alice').dgs).toBe(walletBefore + aliceBalance);
    expect(tableBalanceOf(chain, 'Bob')).toBe(bobBalance);
  });

  test('versioning#3 the web client sends a Join to a table with the same MAJOR.MINOR and another PATCH', async () => {
    const { chain } = await startTestChain({ testTableVersion: '0.1.7' });
    const { address, compatible } = testTableOf(chain);
    // A Join needs one blind in the player balance (table-flow intent 8).
    expect(await chain.deposit('Bob', address, UNIT)).toEqual({ ok: true });
    const logLength = chain.messageLog().length;

    const result = await chain.join('Bob', address);

    expect(compatible).toBe(true);
    expect(result).toEqual({ ok: true });
    expect(chain.messageLog()).toHaveLength(logLength + 1);
  });

  test('versioning#3 the web client sends nothing to a table with another MINOR', async () => {
    const { chain } = await startTestChain({ testTableVersion: '0.2.0' });
    const { address, compatible } = testTableOf(chain);
    const logLength = chain.messageLog().length;

    const result = await chain.join('Bob', address);

    expect(compatible).toBe(false);
    expect(result).toEqual({ ok: false, code: '-1', name: 'VersionMismatch', tableVersion: '0.2', consoleVersion: '0.1' });
    expect(chain.messageLog()).toHaveLength(logLength);
  });
});
