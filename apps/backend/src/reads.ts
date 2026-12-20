import { Cell } from '@ton/core';
import { feePricesFromParams } from '@stdg/contracts-ts/src/fee-prices';
import type { FeePricesMessage } from '@stdg/backend-api';
import type { TonApi } from './ton-api';

/** A version as MAJOR, MINOR and PATCH. */
export type Version = readonly [number, number, number];

/**
 * Reads `get_version()` of a table (versioning.md, *Checks of the backend*, step 1).
 *
 * @param api - The TON HTTP API client.
 * @param address - The table address.
 * @returns The version. A failed get method throws.
 */
export const readTableVersion = async (api: TonApi, address: string): Promise<Version> => {
  const { exitCode, stack } = await api.runGetMethod(address, 'get_version', []);
  const [major, minor, patch] = stack.map(({ value }) => Number(BigInt(value)));
  if (exitCode !== 0 || major === undefined || minor === undefined || patch === undefined) {
    throw new Error(`get_version() of ${address} failed with exit code ${exitCode}`);
  }

  return [major, minor, patch];
};

/** True for the version 0.0.0 of a table with no config (versioning.md, *Terms*). */
export const isNotReady = ([major, minor, patch]: Version): boolean => major === 0 && minor === 0 && patch === 0;

/**
 * Reads the fee prices of the basechain: config parameters 21 and 25.
 *
 * @param api - The TON HTTP API client.
 * @returns The fee prices, each value as decimal text.
 */
export const readFeePrices = async (api: TonApi): Promise<FeePricesMessage> => {
  const [param21, param25] = await Promise.all([api.getConfigParam(21), api.getConfigParam(25)]);
  const { gas, forward } = feePricesFromParams(Cell.fromBase64(param21), Cell.fromBase64(param25));

  return {
    gas: {
      flatGasLimit: gas.flatGasLimit.toString(),
      flatGasPrice: gas.flatGasPrice.toString(),
      gasPrice: gas.gasPrice.toString()
    },
    forward: {
      lumpPrice: forward.lumpPrice.toString(),
      bitPrice: forward.bitPrice.toString(),
      cellPrice: forward.cellPrice.toString()
    }
  };
};
