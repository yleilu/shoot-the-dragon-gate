import { describe, expect, test } from 'bun:test';
import { beginCell, Cell } from '@ton/core';
import type { SendMessageResult } from '@ton/sandbox';
import {
  DEPOSIT_FORWARD_TON,
  DEPOSIT_TON,
  gameLobby,
  JettonWallet,
  jettonWallet,
  MIN_TON_JOIN,
  MIN_TON_LEAVE,
  MIN_TON_OPEN_TABLE,
  MIN_TON_PASS,
  MIN_TON_SET_NEXT_CARDS,
  MIN_TON_SHOOT,
  MIN_TON_TIMEOUT,
  MIN_TON_WITHDRAW,
  testGameTable,
} from '@stdg/contracts-ts';
import { UNIT } from '../src/game/format';
import { firstFailedTransaction, isExcessRefusal, startSimulated } from '../src/chain/simulated/start';
import type { SimulatedWorld } from '../src/chain/simulated/start';
import { START_MS } from '../src/chain/simulated/support';

// Bob 3♠ 9♠, hit 9♥ (a post). Alice 2♠ 10♠. Bob 4♠ J♠. Alice 5♠ Q♠.
const QUEUE = [2, 8, 21, 1, 9, 3, 10, 4, 11];
const QUEUE_SLOTS = 32;
const CARD_BITS = 6;

const nextCards = (values: readonly number[]): testGameTable.NextCards => {
  const packed = values.reduce(
    (acc, value, index) => acc | (BigInt(value) << BigInt(CARD_BITS * (QUEUE_SLOTS - 1 - index))),
    0n,
  );

  return testGameTable.NextCards.create({
    count: BigInt(values.length),
    values: beginCell().storeUint(packed, CARD_BITS * QUEUE_SLOTS).endCell().beginParse(),
  });
};

const expectSuccess = (world: SimulatedWorld, kind: string, result: SendMessageResult): void => {
  const failure = firstFailedTransaction(result, (transaction) => isExcessRefusal(transaction, world.minter.address));
  const message = failure === null ? '' : `${kind} failed with exit code ${failure.exitCode}`;

  expect(message).toBe('');
};

const playerWallet = (world: SimulatedWorld, name: string): SimulatedWorld['players'][number]['wallet'] => {
  const player = world.players.find((candidate) => candidate.name === name);
  if (player === undefined) {
    throw new Error(`No player ${name}`);
  }

  return player.wallet;
};

const deposit = async (world: SimulatedWorld, name: string, amount: bigint): Promise<SendMessageResult> => {
  const wallet = playerWallet(world, name);
  const jettonWalletAddress = await world.minter.getWalletAddress(wallet.address);
  const playerJettonWallet = world.blockchain.openContract(JettonWallet.fromAddress(jettonWalletAddress));

  return playerJettonWallet.sendAskToTransfer(
    wallet.getSender(),
    DEPOSIT_TON,
    {
      queryId: 0n,
      jettonAmount: amount,
      transferRecipient: world.testTable.address,
      sendExcessesTo: wallet.address,
      customPayload: null,
      forwardTonAmount: DEPOSIT_FORWARD_TON,
      forwardPayload: jettonWallet.PayloadInline.create({ value: Cell.EMPTY.beginParse() }),
    },
    { bounce: true },
  );
};

describe('gas probe', () => {
  test('demo#2 each message succeeds with its minimum TON on @ton/sandbox', async () => {
    const world = await startSimulated({ nowSeconds: START_MS / 1e3 });
    const { testTable, operator, maintainer, lobby } = world;
    const alice = playerWallet(world, 'Alice');
    const bob = playerWallet(world, 'Bob');
    const carol = playerWallet(world, 'Carol');
    const bounce = { bounce: true };

    expectSuccess(world, 'Deposit Alice', await deposit(world, 'Alice', 50n * UNIT));
    expectSuccess(world, 'Deposit Bob', await deposit(world, 'Bob', 50n * UNIT));
    expectSuccess(
      world,
      'SetNextCards',
      await testTable.sendSetNextCards(operator.getSender(), MIN_TON_SET_NEXT_CARDS, { cards: { ref: nextCards(QUEUE) } }, bounce),
    );
    expectSuccess(world, 'Join Bob', await testTable.sendJoin(bob.getSender(), MIN_TON_JOIN, {}, bounce));
    expectSuccess(world, 'Join Alice', await testTable.sendJoin(alice.getSender(), MIN_TON_JOIN, {}, bounce));
    expectSuccess(world, 'Shoot', await testTable.sendShoot(bob.getSender(), MIN_TON_SHOOT, { bet: UNIT, choice: null }, bounce));
    expectSuccess(world, 'Pass', await testTable.sendPass(alice.getSender(), MIN_TON_PASS, {}, bounce));

    const { roundId, turn } = await testTable.getRound();
    if (turn === null) {
      throw new Error('No turn waits for Bob');
    }
    world.blockchain.now = Number(turn.deadline) + 1;
    expectSuccess(world, 'Timeout', await testTable.sendTimeout(maintainer.getSender(), MIN_TON_TIMEOUT, { roundId }, bounce));
    const after = await testTable.getRound();
    expect(after.turn === null ? null : after.turn.player.equals(alice.address)).toBe(true);

    expectSuccess(world, 'Leave', await testTable.sendLeave(bob.getSender(), MIN_TON_LEAVE, {}, bounce));
    const bobBalance = await testTable.getBalance(bob.address);
    expect(bobBalance).toBeGreaterThan(0n);
    expectSuccess(world, 'Withdraw', await testTable.sendWithdraw(bob.getSender(), MIN_TON_WITHDRAW, { amount: bobBalance }, bounce));
    expect(await testTable.getBalance(bob.address)).toBe(0n);

    const params = gameLobby.TableParams.create({ blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n });
    expectSuccess(world, 'OpenTable', await lobby.sendOpenTable(carol.getSender(), MIN_TON_OPEN_TABLE, { queryId: 1n, params }, bounce));
    expect(await lobby.getNextTableIndex()).toBe(1n);
  });
});
