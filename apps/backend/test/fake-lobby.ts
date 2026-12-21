import { beginCell } from '@ton/core';
import type { Address } from '@ton/core';
import type { StackEntry } from '../src/ton-api';
import type { FakeTonApi } from './fake-ton-api';

const num = (value: bigint | number): StackEntry => ({ type: 'num', value: `0x${BigInt(value).toString(16)}` });

/** An address as a getter returns it, and as a get method argument: a slice. */
export const addressSlice = (address: Address): StackEntry => ({
  type: 'slice',
  value: beginCell().storeAddress(address).endCell().toBoc().toString('base64')
});

/**
 * Makes `table` the table of an index of GameLobby: `get_origin()` of the table gives the lobby and the
 * index, and `get_table_address(index)` of the lobby gives the table.
 *
 * @param fake - The fake TON API.
 * @param lobby - The GameLobby address.
 * @param table - The table address.
 * @param index - The table index.
 */
export const setLobbyTable = (fake: FakeTonApi, lobby: Address, table: Address, index: number): void => {
  fake.setGetMethod(table.toRawString(), 'get_origin', [addressSlice(lobby), num(index)]);
  fake.setGetMethod(lobby.toRawString(), 'get_table_address', [addressSlice(table)], [num(index)]);
};

/** Sets `get_next_table_index()` of GameLobby. */
export const setNextTableIndex = (fake: FakeTonApi, lobby: Address, next: number): void => {
  fake.setGetMethod(lobby.toRawString(), 'get_next_table_index', [num(next)]);
};

/** Sets `get_wallet_address(owner)` of the jetton master. */
export const setJettonWallet = (fake: FakeTonApi, master: Address, owner: Address, wallet: Address): void => {
  fake.setGetMethod(master.toRawString(), 'get_wallet_address', [addressSlice(wallet)], [addressSlice(owner)]);
};
