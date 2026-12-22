import { describe, expect, test } from 'bun:test';
import { beginCell, Cell, Dictionary } from '@ton/core';
import { feePricesFromParams, feePricesOf } from './fee-prices';
import { forwardFee, gasFee } from './fees';

// Parameter 21 and parameter 25 of the default config of @ton/sandbox 0.45.0, built field by field
// as the TL-B of the config says (block.tlb: GasLimitsPrices, MsgForwardPrices).
const gasParam = (flatGasLimit: bigint, flatGasPrice: bigint, gasPrice: bigint): Cell =>
  beginCell()
    .storeUint(0xd1, 8)
    .storeUint(flatGasLimit, 64)
    .storeUint(flatGasPrice, 64)
    .storeUint(0xde, 8)
    .storeUint(gasPrice, 64)
    .storeUint(1_000_000, 64)
    .storeUint(70_000_000, 64)
    .storeUint(10_000, 64)
    .storeUint(10_000_000, 64)
    .storeUint(1_000_000_000, 64)
    .storeUint(1_000_000_000, 64)
    .endCell();

const forwardParam = (lump: bigint, bit: bigint, cell: bigint): Cell =>
  beginCell()
    .storeUint(0xea, 8)
    .storeUint(lump, 64)
    .storeUint(bit, 64)
    .storeUint(cell, 64)
    .storeUint(98_304, 32)
    .storeUint(21_845, 16)
    .storeUint(21_845, 16)
    .endCell();

const params = (): readonly [Cell, Cell] => [
  gasParam(100n, 6_667n, 4_369_067n),
  forwardParam(66_667n, 4_369_067n, 436_906_667n),
];

describe('fee prices', () => {
  test('demo#2 the fee prices of the default sandbox config give a gas fee of 66668 nanoton for 1000 gas', () => {
    const prices = feePricesFromParams(...params());

    expect(gasFee(prices.gas, 1000n)).toBe(66_668n);
  });

  test('demo#2 the forward fee of 1000 bits and 3 cells at the default prices is 153334', () => {
    const prices = feePricesFromParams(...params());

    expect(forwardFee(prices.forward, 1000n, 3n)).toBe(153_334n);
  });

  const configOf = (entries: readonly (readonly [number, Cell])[]): Cell => {
    const dict = Dictionary.empty(Dictionary.Keys.Int(32), Dictionary.Values.Cell());
    for (const [index, cell] of entries) {
      dict.set(index, cell);
    }

    return beginCell().storeDictDirect(dict).endCell();
  };

  test('demo#2 feePricesOf reads parameters 21 and 25 of a config cell', () => {
    const [p21, p25] = params();

    expect(feePricesOf(configOf([[21, p21], [25, p25], [20, p21]]))).toEqual(feePricesFromParams(p21, p25));
    expect(feePricesOf(configOf([[21, p21], [25, p25]])).gas).toEqual({ flatGasLimit: 100n, flatGasPrice: 6_667n, gasPrice: 4_369_067n });
  });

  test('demo#2 feePricesOf throws when parameter 25 is missing', () => {
    const [p21] = params();

    expect(() => feePricesOf(configOf([[21, p21]]))).toThrow('parameter 25');
  });
});
