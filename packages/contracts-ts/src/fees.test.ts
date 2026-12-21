import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import * as fees from './fees';
import { forwardFee, gasFee, minTon, timeoutReserve, type FeePrices } from './fees';

const contractsDir = join(import.meta.dir, '../../../contracts/contracts');
const sources = ['fees.tolk', 'lobby-handlers.tolk', 'test-cards.tolk'].map((file) =>
  readFileSync(join(contractsDir, file), 'utf8'),
);
const pattern = /^const (GAS_\w+|\w+_BITS|\w+_CELLS): int = (\d+)$/gm;

const tolkConstants = sources
  .flatMap((source) => [...source.matchAll(pattern)])
  .map(([, name, value]) => ({ name, value: BigInt(value) }));

const exported = fees as Readonly<Record<string, unknown>>;

// The default config of the sandbox: parameter 21 and parameter 25 of the basechain.
const defaultPrices: FeePrices = {
  gas: { flatGasLimit: 100n, flatGasPrice: 6_667n, gasPrice: 4_369_067n },
  forward: { lumpPrice: 66_667n, bitPrice: 4_369_067n, cellPrice: 436_906_667n },
};

describe('fees', () => {
  test('demo#2 the TS gas constants and message sizes equal the constants of the Tolk sources', () => {
    const tsNames = Object.keys(exported).filter((name) => /^(GAS_\w+|\w+_BITS|\w+_CELLS)$/.test(name));

    expect(tsNames.sort()).toEqual(tolkConstants.map(({ name }) => name).sort());
    for (const { name, value } of tolkConstants) {
      expect(exported[name]).toBe(value);
    }
  });

  test('demo#2 the console deposit amounts have the spec values', () => {
    expect(fees.DEPOSIT_TON).toBe(100_000_000n);
    expect(fees.DEPOSIT_FORWARD_TON).toBe(10_000_000n);
  });

  test('demo#2 the fixed minimum TON constants are removed', () => {
    expect(Object.keys(exported).filter((name) => name.startsWith('MIN_TON_') || name === 'TIMEOUT_RESERVE')).toEqual([]);
  });

  test('demo#2 minTon of a turn message is 1.5 times the gas fee of its gas constant, rounded up', () => {
    const fee = gasFee(defaultPrices.gas, fees.GAS_JOIN);

    expect(minTon('Join', defaultPrices)).toBe((fee * 3n + 1n) / 2n);
  });

  test('demo#2 minTon of the open message adds the InitTable minimum with no second factor', () => {
    const lobbyStep = gasFee(defaultPrices.gas, fees.GAS_OPEN_TABLE) +
      forwardFee(defaultPrices.forward, fees.DEPLOY_MESSAGE_BITS, fees.DEPLOY_MESSAGE_CELLS);

    expect(minTon('OpenTable', defaultPrices)).toBe((lobbyStep * 3n + 1n) / 2n + minTon('InitTable', defaultPrices));
  });

  test('demo#2 minTon of Withdraw and InitTable count the later steps', () => {
    const { gas, forward } = defaultPrices;
    const withdraw =
      gasFee(gas, fees.GAS_WITHDRAW) +
      forwardFee(forward, fees.ASK_TO_TRANSFER_BITS, fees.ASK_TO_TRANSFER_CELLS) +
      gasFee(gas, fees.GAS_TABLE_WALLET_STEP) +
      forwardFee(forward, fees.INTERNAL_TRANSFER_BITS, fees.INTERNAL_TRANSFER_CELLS) +
      gasFee(gas, fees.GAS_RECEIVER_WALLET_STEP);
    const init =
      gasFee(gas, fees.GAS_INIT_TABLE) +
      forwardFee(forward, fees.REQUEST_WALLET_BITS, fees.REQUEST_WALLET_CELLS) +
      gasFee(gas, fees.GAS_MASTER_STEP) +
      forwardFee(forward, fees.RESPONSE_WALLET_BITS, fees.RESPONSE_WALLET_CELLS) +
      gasFee(gas, fees.GAS_REPLY_STEP) +
      forwardFee(forward, fees.TABLE_WALLET_SET_BITS, fees.TABLE_WALLET_SET_CELLS) +
      forwardFee(forward, fees.TABLE_READY_BITS, fees.TABLE_READY_CELLS) +
      gasFee(gas, fees.GAS_READY_STEP) +
      forwardFee(forward, fees.TABLE_OPENED_BITS, fees.TABLE_OPENED_CELLS);

    expect(minTon('Withdraw', defaultPrices)).toBe((withdraw * 3n + 1n) / 2n);
    expect(minTon('InitTable', defaultPrices)).toBe((init * 3n + 1n) / 2n);
  });

  test('demo#2 minTon of SetNextCards uses GAS_SET_NEXT_CARDS', () => {
    expect(minTon('SetNextCards', defaultPrices)).toBe((gasFee(defaultPrices.gas, fees.GAS_SET_NEXT_CARDS) * 3n + 1n) / 2n);
  });

  test('demo#2 timeoutReserve is the Timeout minimum plus 10000000 nanoton', () => {
    expect(timeoutReserve(defaultPrices)).toBe(minTon('Timeout', defaultPrices) + 10_000_000n);
  });

  test('demo#2 doubled prices give a larger minimum TON for each message', () => {
    const doubled: FeePrices = {
      gas: { ...defaultPrices.gas, flatGasPrice: 13_334n, gasPrice: 8_738_134n },
      forward: { lumpPrice: 133_334n, bitPrice: 8_738_134n, cellPrice: 873_813_334n },
    };

    for (const message of ['Join', 'Leave', 'Shoot', 'Pass', 'Timeout', 'Withdraw', 'InitTable', 'SetNextCards', 'OpenTable'] as const) {
      expect(minTon(message, doubled)).toBeGreaterThan(minTon(message, defaultPrices));
    }
  });
});
