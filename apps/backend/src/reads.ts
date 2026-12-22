import { Address, Cell, TupleReader } from '@ton/core';
import { feePricesFromParams } from '@stdg/contracts-ts/src/fee-prices';
import { GameTable } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { EMPTY_COPY, tableCopyOf, withUpkeep } from './table-fold';
import type { ContractProvider, TupleItem } from '@ton/core';
import type { FeePricesMessage, TableConfigMessage } from '@stdg/backend-api';
import type { TableCopy } from './table-fold';
import type { StackEntry, TonApi } from './ton-api';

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
  const [major, minor, patch] = stack.map((entry) => (entry.type === 'num' ? Number(BigInt(entry.value)) : undefined));
  if (exitCode !== 0 || major === undefined || minor === undefined || patch === undefined) {
    throw new Error(`get_version() of ${address} failed with exit code ${exitCode}`);
  }

  return [major, minor, patch];
};

/**
 * Reads `get_config()` of a ready table for its state messages. The config never changes after the
 * table is ready, so the table object reads it one time.
 *
 * @param api - The TON HTTP API client.
 * @param address - The raw table address.
 * @returns The config with no version and no addresses. A table with no config throws.
 */
export const readTableConfig = async (api: TonApi, address: string): Promise<TableConfigMessage> => {
  const config = await GameTable.fromAddress(Address.parse(address)).getConfig(getterProvider(api, address));
  if (config === null) {
    throw new Error(`get_config() of ${address} gave no config`);
  }

  return {
    blind: config.blind.toString(),
    turnTime: Number(config.turnTime),
    deckCount: Number(config.deckCount),
    minPlayers: Number(config.minPlayers),
    maxSeats: Number(config.maxSeats)
  };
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

  return feePricesMessageOf(param21, param25);
};

/**
 * Gives the fee prices of config parameters 21 and 25.
 *
 * @param param21 - Config parameter 21 as a base64 BOC.
 * @param param25 - Config parameter 25 as a base64 BOC.
 * @returns The fee prices, each value as decimal text.
 */
export const feePricesMessageOf = (param21: string, param25: string): FeePricesMessage => {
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

const tupleItemOf = (entry: StackEntry): TupleItem => {
  switch (entry.type) {
    case 'num':
      return {
        type: 'int',
        value: entry.value.startsWith('-') ? -BigInt(entry.value.slice(1)) : BigInt(entry.value)
      };
    case 'cell':
      return { type: 'cell', cell: Cell.fromBase64(entry.value) };
    case 'slice':
      return { type: 'slice', cell: Cell.fromBase64(entry.value) };
    // A list is a chain of pairs that ends in null. A list with no elements is a TVM null (see `StackEntry`).
    case 'list':
      return entry.value.reduceRight<TupleItem>((rest, item) => ({ type: 'tuple', items: [tupleItemOf(item), rest] }), {
        type: 'null'
      });
    case 'tuple':
      return { type: 'tuple', items: entry.value.map(tupleItemOf) };
  }
};

const getMethodsOnly = (): never => {
  throw new Error('The getter provider only runs get methods');
};

// A get method argument as toncenter takes it. A getter of this game takes only numbers and addresses.
const stackEntryOf = (item: TupleItem): StackEntry => {
  switch (item.type) {
    case 'int':
      return { type: 'num', value: item.value < 0n ? `-0x${(-item.value).toString(16)}` : `0x${item.value.toString(16)}` };
    case 'slice':
    case 'cell':
      return { type: item.type, value: item.cell.toBoc().toString('base64') };
    default:
      throw new Error(`The getter provider sends no ${item.type} argument`);
  }
};

/**
 * A contract provider for a generated wrapper that runs each getter through the TON HTTP API.
 *
 * @param api - The TON HTTP API client.
 * @param address - The contract address.
 * @returns The provider. A getter with a non-zero exit code throws. Each other provider method throws.
 */
export const getterProvider = (api: TonApi, address: string): ContractProvider => ({
  get: async (name, args) => {
    if (typeof name !== 'string') {
      throw new Error('The getter provider runs only get methods with a name');
    }

    const { exitCode, stack } = await api.runGetMethod(address, name, args.map(stackEntryOf));
    if (exitCode !== 0) {
      throw new Error(`${name}() of ${address} failed with exit code ${exitCode}`);
    }

    return { stack: new TupleReader(stack.map(tupleItemOf)) };
  },
  getState: getMethodsOnly,
  external: getMethodsOnly,
  internal: getMethodsOnly,
  open: getMethodsOnly,
  getTransactions: getMethodsOnly
});

// The most tries of a getter read whose account lt moves during the read. Provisional, not measured.
const STABLE_LT_TRIES = 3;

// Runs `read` between two reads of the last lt of the account. When the lt did not move, the result
// of `read` is the state at that lt. So a later fold starts at the right transaction.
const atStableLt = async <T>(api: TonApi, address: string, read: () => Promise<T>): Promise<{ value: T; lastLt: bigint }> => {
  for (let tries = 0; tries < STABLE_LT_TRIES; tries += 1) {
    const { lastLt: before } = await api.getAccountState(address);
    const value = await read();
    const { lastLt: after } = await api.getAccountState(address);
    if (before === after) {
      return { value, lastLt: after };
    }
  }

  throw new Error(`The lt of ${address} moved during each of ${STABLE_LT_TRIES} getter reads`);
};

/**
 * Reads the copy of a table from its getters, at its first start (architecture.md, *Table object*).
 *
 * @param api - The TON HTTP API client.
 * @param address - The raw table address.
 * @returns The copy. Its last applied lt is the lt of the getter state.
 */
export const readTableCopy = async (api: TonApi, address: string): Promise<TableCopy> => {
  const table = GameTable.fromAddress(Address.parse(address));
  const provider = getterProvider(api, address);
  const {
    value: [seats, balances, ledger, round],
    lastLt
  } = await atStableLt(api, address, () =>
    Promise.all([table.getSeats(provider), table.getBalances(provider), table.getLedger(provider), table.getRound(provider)])
  );

  return tableCopyOf({ seats, balances, ledger, round }, lastLt);
};

/**
 * Reads only the upkeep values of a table from the upkeep getter. The upkeep interface is the same in
 * each version, so this read also serves an out-of-date table (versioning.md, *Timeout across versions*).
 *
 * @param api - The TON HTTP API client.
 * @param address - The raw table address.
 * @returns A copy with no seat, no balance and no pot, and the upkeep values.
 */
export const readUpkeepCopy = async (api: TonApi, address: string): Promise<TableCopy> => {
  const table = GameTable.fromAddress(Address.parse(address));
  const { value, lastLt } = await atStableLt(api, address, () => table.getUpkeepState(getterProvider(api, address)));

  return { ...withUpkeep(EMPTY_COPY, value), lastLt };
};
