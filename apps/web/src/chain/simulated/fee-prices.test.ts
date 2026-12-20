import { describe, expect, test } from 'bun:test';
import { gameLobby, minTon, timeoutReserve } from '@stdg/contracts-ts';
import type { FeeMessage } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { firstFailedTransaction } from './start';
import type { SimulatedWorld } from './start';
import { doublePrices, expectOk, openSent, startTestChain, testTableOf, walletOf } from './support';

const MESSAGES: readonly FeeMessage[] = ['Join', 'Leave', 'Shoot', 'Pass', 'Timeout', 'Withdraw', 'InitTable', 'SetNextCards', 'OpenTable'];
const OPEN_PARAMS = { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 } as const;

// Bob draws 3♠ 9♠ and hits 5♠, Alice draws 2♠ 10♠ and passes, then Bob draws 4♠ J♠.
const QUEUE = [2, 8, 4, 1, 9, 3, 10];

const minimaOf = (world: SimulatedWorld): readonly bigint[] => MESSAGES.map((message) => minTon(message, world.feePrices()));

const lobbyParams = gameLobby.TableParams.create({ blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n });

describe('the fee prices of the simulated chain', () => {
  test('demo#2 doubling the gas prices of the simulated chain raises each minimum TON, and the table accepts each message with that minimum', async () => {
    const started = await startTestChain();
    const { chain, world } = started;
    const { address } = testTableOf(chain);
    expectOk('Bob deposit', await chain.deposit('Bob', address, 50n * UNIT));
    expectOk('Alice deposit', await chain.deposit('Alice', address, 50n * UNIT));
    expectOk('SetNextCards', await chain.testControls.setNextCards(address, QUEUE));
    const before = minimaOf(world);
    const reserveBefore = timeoutReserve(world.feePrices());

    doublePrices(world.blockchain);
    const after = minimaOf(world);

    after.forEach((minimum, index) => {
      expect(minimum).toBeGreaterThan(before[index] ?? minimum);
    });
    expect(timeoutReserve(world.feePrices())).toBeGreaterThan(reserveBefore);
    expectOk('Bob join', await chain.join('Bob', address));
    expectOk('Alice join', await chain.join('Alice', address));
    expectOk('Bob shoot', await chain.shoot('Bob', address, UNIT, null));
    expectOk('Alice pass', await chain.pass('Alice', address));
    const { roundId, turn } = testTableOf(chain);
    if (turn === null) {
      throw new Error('No turn after the pass of Alice');
    }
    await chain.testControls.moveChainTime(turn.deadline - chain.snapshot().chainTime);
    expect(chain.messageLog().filter(({ op }) => op === 'Timeout')).toEqual([
      expect.objectContaining({ from: 'maintainer', roundId, ok: true }),
    ]);
    expectOk('Bob leave', await chain.leave('Bob', address));
    expectOk('Bob withdraw', await chain.withdraw('Bob', address, UNIT));
    const opened = await openSent(chain, 'Carol', OPEN_PARAMS);
    expect(opened.result).toMatchObject({ ok: true });
  });

  test('demo#2 after the doubling, a Join with the minimum of the old prices fails with 1100', async () => {
    const { chain, world } = await startTestChain();
    const { address } = testTableOf(chain);
    expectOk('Bob deposit', await chain.deposit('Bob', address, 50n * UNIT));
    const oldMinimum = minTon('Join', world.feePrices());

    doublePrices(world.blockchain);
    const result = await world.testTable.sendJoin(walletOf(world, 'Bob').getSender(), oldMinimum, {});

    expect(firstFailedTransaction(result)).toEqual({ exitCode: 1100 });
  });

  test('demo#2 a Join with exactly the minimum TON succeeds, and one nanoton less fails with 1100', async () => {
    const { chain, world } = await startTestChain();
    const { address } = testTableOf(chain);
    expectOk('Bob deposit', await chain.deposit('Bob', address, 50n * UNIT));
    expectOk('Alice deposit', await chain.deposit('Alice', address, 50n * UNIT));
    const minimum = minTon('Join', world.feePrices());

    const short = await world.testTable.sendJoin(walletOf(world, 'Alice').getSender(), minimum - 1n, {});
    const exact = await world.testTable.sendJoin(walletOf(world, 'Bob').getSender(), minimum, {});

    expect(firstFailedTransaction(short)).toEqual({ exitCode: 1100 });
    expect(firstFailedTransaction(exact)).toBeNull();
  });

  test('demo#2 an open with exactly the open minimum gets TableOpened, and one nanoton less gets TableOpenRefused 1800', async () => {
    const { chain, world } = await startTestChain();
    const wallet = walletOf(world, 'Dave');
    const minimum = minTon('OpenTable', world.feePrices());

    const short = await world.lobby.sendOpenTable(wallet.getSender(), minimum - 1n, { queryId: 7n, params: lobbyParams });
    const opened = await openSent(chain, 'Carol', OPEN_PARAMS);

    const refusal = short.transactions
      .flatMap(({ inMessage }) => (inMessage === undefined || inMessage === null ? [] : [inMessage.body.beginParse()]))
      .filter((body) => body.remainingBits >= 32 && body.preloadUint(32) === gameLobby.TableOpenRefused.PREFIX)
      .map((body) => gameLobby.TableOpenRefused.fromSlice(body));
    expect(refusal).toEqual([gameLobby.TableOpenRefused.create({ queryId: 7n, exitCode: 1800n })]);
    expect(opened.result).toEqual({ ok: true, table: (await world.lobby.getTableAddress(0n)).toRawString() });
  });
});
