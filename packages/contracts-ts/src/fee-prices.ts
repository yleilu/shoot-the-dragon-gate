import { Cell, Dictionary } from '@ton/core';
import type { FeePrices } from './fees';

const GAS_FLAT_TAG = 0xd1;
const GAS_PRICES_TAG = 0xdd;
const GAS_PRICES_EXT_TAG = 0xde;
const FORWARD_PRICES_TAG = 0xea;

/** Reads the gas prices of config parameter 21 and the forward prices of config parameter 25 (block.tlb). */
export const feePricesFromParams = (param21: Cell, param25: Cell): FeePrices => {
  const gas = param21.beginParse();
  if (gas.loadUint(8) !== GAS_FLAT_TAG) {
    throw new Error('config parameter 21 has no flat gas prefix');
  }
  const flatGasLimit = gas.loadUintBig(64);
  const flatGasPrice = gas.loadUintBig(64);
  const kind = gas.loadUint(8);
  if (kind !== GAS_PRICES_TAG && kind !== GAS_PRICES_EXT_TAG) {
    throw new Error('config parameter 21 has an unknown gas prices tag');
  }
  const gasPrice = gas.loadUintBig(64);

  const forward = param25.beginParse();
  if (forward.loadUint(8) !== FORWARD_PRICES_TAG) {
    throw new Error('config parameter 25 has an unknown tag');
  }

  return {
    gas: { flatGasLimit, flatGasPrice, gasPrice },
    forward: {
      lumpPrice: forward.loadUintBig(64),
      bitPrice: forward.loadUintBig(64),
      cellPrice: forward.loadUintBig(64),
    },
  };
};

/** Reads the fee prices of the basechain from a config cell: a dictionary from int32 to a cell. */
export const feePricesOf = (config: Cell): FeePrices => {
  const params = config.beginParse().loadDictDirect(Dictionary.Keys.Int(32), Dictionary.Values.Cell());
  const param21 = params.get(21);
  const param25 = params.get(25);
  if (!param21) {
    throw new Error('the config has no parameter 21');
  }
  if (!param25) {
    throw new Error('the config has no parameter 25');
  }

  return feePricesFromParams(param21, param25);
};
