import { Address, beginCell, Dictionary } from '@ton/core';
import { Seat } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import type { Cell } from '@ton/core';
import type { StackEntry } from '../src/ton-api';
import type { FakeTonApi } from './fake-ton-api';

/** The state of a fake GameTable, as its getters give it. */
export interface FakeTableState {
  readonly seats: readonly {
    readonly seatKey: number;
    readonly player: Address;
    readonly timeoutCount: number;
    /** Default true. */
    readonly paid?: boolean;
    /** Default false. */
    readonly pendingSkip?: boolean;
  }[];
  readonly balances: readonly (readonly [Address, bigint])[];
  readonly pot: bigint;
  readonly roundId: bigint;
  readonly turn: { readonly player: Address; readonly gate1: number; readonly gate2: number; readonly deadlineS: number } | null;
}

/** The config of a fake table, as `get_config()` gives it, with no version and no addresses. */
export interface FakeTableConfig {
  readonly blind: bigint;
  readonly turnTime: number;
  readonly deckCount: number;
  readonly minPlayers: number;
  readonly maxSeats: number;
}

/** The config of each fake table. */
export const FAKE_CONFIG: FakeTableConfig = { blind: 1_000_000_000n, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 };

/** A table with no seat, no balance and no turn. */
export const EMPTY_TABLE: FakeTableState = { seats: [], balances: [], pot: 0n, roundId: 0n, turn: null };

const num = (value: bigint | number): StackEntry => ({ type: 'num', value: `0x${BigInt(value).toString(16)}` });
// A TVM null as toncenter writes it (see `StackEntry`).
const NULL: StackEntry = { type: 'list', value: [] };
const cellEntry = (cell: Cell): StackEntry => ({ type: 'cell', value: cell.toBoc().toString('base64') });
const addressEntry = (address: Address): StackEntry => ({
  type: 'slice',
  value: beginCell().storeAddress(address).endCell().toBoc().toString('base64')
});

// A map as a getter returns it: null when it is empty, else its root cell.
const dictEntry = <K extends number | bigint | Address, V>(dict: Dictionary<K, V>): StackEntry =>
  dict.size === 0 ? NULL : cellEntry(beginCell().storeDictDirect(dict).endCell());

const SEAT_VALUE = { serialize: Seat.store, parse: Seat.fromSlice };
// The jetton master and the maintainer of the config: the table object reads neither.
const FAKE_CONFIG_ADDRESS = new Address(0, Buffer.alloc(32, 0xcf));

/**
 * Sets the getters of a fake table that the table object reads at its first start, and gives the table
 * an account.
 *
 * @param fake - The fake TON API.
 * @param address - The raw table address.
 * @param state - The state of the table.
 * @param version - The result of `get_version()`.
 */
export const setTableGetters = (
  fake: FakeTonApi,
  address: string,
  state: FakeTableState,
  version: readonly [number, number, number] = [0, 1, 0]
): void => {
  const seats = Dictionary.empty(Dictionary.Keys.BigUint(32), SEAT_VALUE);
  state.seats.forEach(({ seatKey, player, timeoutCount, paid = true, pendingSkip = false }) =>
    seats.set(BigInt(seatKey), Seat.create({ player, paid, pendingSkip, timeoutCount: BigInt(timeoutCount) }))
  );
  const balances = Dictionary.empty(Dictionary.Keys.Address(), Dictionary.Values.BigVarUint(4));
  state.balances.forEach(([player, balance]) => balances.set(player, balance));
  const { turn } = state;
  const seatKey = turn === null ? 0 : (state.seats.find(({ player }) => player.equals(turn.player))?.seatKey ?? 0);
  // A wide nullable of 5 values: the values and a type id, or 5 nulls and the type id 0.
  const turnEntries =
    turn === null
      ? [NULL, NULL, NULL, NULL, NULL, num(0)]
      : [num(seatKey), addressEntry(turn.player), num(turn.gate1), num(turn.gate2), num(turn.deadlineS), num(1)];

  fake.accounts.set(address, { status: 'active', balance: 1_000_000_000n, code: null, data: null });
  fake.setTableVersion(address, version);
  fake.setGetMethod(address, 'get_seats', [dictEntry(seats)]);
  fake.setGetMethod(address, 'get_balances', [dictEntry(balances)]);
  fake.setGetMethod(address, 'get_ledger', [num(state.pot), num(0), num(0)]);
  fake.setGetMethod(address, 'get_round', [num(state.roundId), ...turnEntries, num(0)]);
  const [major, minor, patch] = version;
  const { blind, turnTime, deckCount, minPlayers, maxSeats } = FAKE_CONFIG;
  // A wide nullable of 10 values: the version, the jetton master, the maintainer and the parameters, and the type id.
  fake.setGetMethod(address, 'get_config', [
    num(major),
    num(minor),
    num(patch),
    addressEntry(FAKE_CONFIG_ADDRESS),
    addressEntry(FAKE_CONFIG_ADDRESS),
    num(blind),
    num(turnTime),
    num(deckCount),
    num(minPlayers),
    num(maxSeats),
    num(1)
  ]);
  fake.setGetMethod(address, 'get_upkeep_state', [
    num(state.roundId),
    turn === null ? NULL : addressEntry(turn.player),
    num(turn === null ? 0 : turn.deadlineS)
  ]);
};

/**
 * Adds a transaction of the table with its events.
 *
 * @param fake - The fake TON API.
 * @param address - The raw table address.
 * @param lt - The lt of the transaction.
 * @param events - The event bodies.
 */
export const addTableTransaction = (fake: FakeTonApi, address: string, lt: bigint, events: readonly Cell[] = []): void => {
  fake.transactions.push({
    account: address,
    hash: `table-${lt}`,
    lt,
    nowMs: 0,
    inMessageHash: null,
    events: events.map((cell) => cell.toBoc().toString('base64'))
  });
};
