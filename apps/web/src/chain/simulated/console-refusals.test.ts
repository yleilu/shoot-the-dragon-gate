import { describe, expect, test } from 'bun:test';
import { DEPOSIT_TON, minTon } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { WALLET_FEE_RESERVE } from '../../game/wallet-fee';
import { DEFAULT_FEE_PRICES, expectOk, seatTwo, startTestChain, testTableOf } from './support';

const TON = UNIT;
// The start chain has the default config, so each minimum TON is the minimum at the default fee prices.
const JOIN_MINIMUM = minTon('Join', DEFAULT_FEE_PRICES);
const OPEN_MINIMUM = minTon('OpenTable', DEFAULT_FEE_PRICES);
const OPEN_PARAMS = { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 } as const;

describe('console refusals of the chain connection', () => {
  test('demo#8 a Join from a wallet with less TON than the message plus the fee reserve sends nothing and gives C5', async () => {
    const { chain } = await startTestChain({ playerTon: { Carol: 50_000_000n } });
    const { address } = testTableOf(chain);
    const logLength = chain.messageLog().length;

    const result = await chain.join('Carol', address);

    expect(WALLET_FEE_RESERVE).toBe(TON / 100n);
    expect(result).toEqual({ ok: false, code: 'C5', name: 'WalletTonLow', ton: 50_000_000n, messageTon: JOIN_MINIMUM });
    expect(chain.messageLog()).toHaveLength(logLength);
  });

  test('demo#8 a wallet with exactly the TON of the message plus the fee reserve sends the Join, and the table checks it', async () => {
    const { chain } = await startTestChain({ playerTon: { Carol: JOIN_MINIMUM + TON / 100n } });
    const { address } = testTableOf(chain);

    const result = await chain.join('Carol', address);

    expect(result).toEqual({ ok: false, exitCode: 1203, name: 'JoinBelowBlind' });
    expect(chain.messageLog().at(-1)).toMatchObject({ from: 'Carol', op: 'Join', ok: false });
  });

  test('demo#8 one smallest unit less than the TON of the message plus the fee reserve gives C5', async () => {
    const { chain } = await startTestChain({ playerTon: { Carol: JOIN_MINIMUM + TON / 100n - 1n } });

    const result = await chain.join('Carol', testTableOf(chain).address);

    expect(result).toMatchObject({ ok: false, code: 'C5' });
  });

  test('demo#8 a Deposit counts the TON of the deposit, and the faucet ends the refusal', async () => {
    const { chain } = await startTestChain({ playerTon: { Carol: 50_000_000n } });
    const { address } = testTableOf(chain);

    expect(await chain.deposit('Carol', address, UNIT)).toMatchObject({ code: 'C5', messageTon: DEPOSIT_TON });
    expectOk('faucet', await chain.testControls.faucetTon('Carol'));

    expect(await chain.deposit('Carol', address, UNIT)).toEqual({ ok: true });
  });

  test('demo#8 an open from a wallet with too little TON sends nothing and gives C5', async () => {
    const { chain } = await startTestChain({ playerTon: { Carol: 30_000_000n } });
    const logLength = chain.messageLog().length;

    const result = await chain.openTable('Carol', OPEN_PARAMS);

    expect(result).toEqual({ ok: false, code: 'C5', name: 'WalletTonLow', ton: 30_000_000n, messageTon: OPEN_MINIMUM });
    expect(chain.messageLog()).toHaveLength(logLength);
    expect(chain.snapshot().openLog).toEqual([]);
  });

  test('demo#8 a Shoot with the round id of the current round goes to the table', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 4] });
    const { roundId } = testTableOf(chain);

    expect(await chain.shoot('Bob', address, UNIT, null, roundId)).toEqual({ ok: true });
  });

  test('demo#8 a second Shoot with the round id of the old screen sends nothing and gives C6', async () => {
    const { chain } = await startTestChain();
    // Bob shoots 4 between 2 and 8. Then Alice is on turn with the gates 3 and 9.
    const address = await seatTwo(chain, { queue: [2, 8, 4, 3, 9] });
    const { roundId } = testTableOf(chain);

    const [first, second] = await Promise.all([
      chain.shoot('Bob', address, UNIT, null, roundId),
      chain.shoot('Bob', address, UNIT, null, roundId),
    ]);

    expect(first).toEqual({ ok: true });
    expect(second).toEqual({ ok: false, code: 'C6', name: 'StaleScreen', shown: roundId, round: testTableOf(chain).roundId });
    expect(testTableOf(chain).roundId).not.toBe(roundId);
    expect(chain.messageLog().filter(({ op }) => op === 'Shoot')).toHaveLength(1);
  });

  test('demo#8 a second Pass with the round id of the old screen sends nothing and gives C6', async () => {
    const { chain } = await startTestChain();
    const address = await seatTwo(chain, { queue: [2, 8, 1, 9] });
    const { roundId } = testTableOf(chain);

    const [first, second] = await Promise.all([chain.pass('Bob', address, roundId), chain.pass('Bob', address, roundId)]);

    expect(first).toEqual({ ok: true });
    expect(second).toMatchObject({ ok: false, code: 'C6', shown: roundId });
    expect(chain.messageLog().filter(({ op }) => op === 'Pass')).toHaveLength(1);
  });

  test('demo#8 a Shoot with no round id, as from a player row, goes to the table, and the table checks it', async () => {
    const { chain } = await startTestChain();
    // Bob shoots 4 between 2 and 8. Then Alice is on turn with the gates 3 and 9.
    const address = await seatTwo(chain, { queue: [2, 8, 4, 3, 9] });

    const [first, second] = await Promise.all([chain.shoot('Bob', address, UNIT, null), chain.shoot('Bob', address, UNIT, null)]);

    expect(first).toEqual({ ok: true });
    expect(second).toEqual({ ok: false, exitCode: 1301, name: 'NotOnTurn' });
    expect(testTableOf(chain).turn).toMatchObject({ player: 'Alice', gate1: 3, gate2: 9 });
  });
});
