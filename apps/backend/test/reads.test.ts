// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { Address, beginCell, Dictionary } from '@ton/core';
import { GameTable, Seat } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { describe, expect, test } from 'vitest';
import { getterProvider } from '../src/reads';
import { TonApi } from '../src/ton-api';
import { FAKE_API_KEY, useFakeTonApi } from './fake-ton-api';
import type { StackEntry } from '../src/ton-api';

// The getter stacks of toncenter API v3 (architecture.md, *TON HTTP API*). Each stack below is a real
// answer of testnet toncenter for the table TABLE while it had no seat and no turn.

const TABLE = '0:69d9b5502303db296201a36761672a2e991063c9e492b7ab09bea834922ee0a9';
const PLAYER = new Address(0, Buffer.alloc(32, 0x11));
const NULL_ENTRY: StackEntry = { type: 'list', value: [] };
const num = (value: bigint): StackEntry => ({ type: 'num', value: `0x${value.toString(16)}` });

const tableWith = (method: string, stack: readonly StackEntry[]) => {
  const fake = useFakeTonApi();
  fake.setGetMethod(TABLE, method, stack);
  const api = new TonApi({ baseUrl: 'https://toncenter.test/api/v3', apiKey: FAKE_API_KEY, fetch: (...args) => fetch(...args) });

  return { table: GameTable.fromAddress(Address.parse(TABLE)), provider: getterProvider(api, TABLE) };
};

describe('getter reads through toncenter', () => {
  test('architecture#4 a map getter reads the toncenter null of an empty map as an empty map', async () => {
    // The real answer of `get_seats` for a table with no seat.
    const { table, provider } = tableWith('get_seats', [{ type: 'list', value: [] }]);

    expect((await table.getSeats(provider)).size).toBe(0);
  });

  test('architecture#4 a map getter reads a map cell as the map', async () => {
    const seats = Dictionary.empty(Dictionary.Keys.BigUint(32), { serialize: Seat.store, parse: Seat.fromSlice });
    seats.set(3n, Seat.create({ player: PLAYER, paid: true, pendingSkip: false, timeoutCount: 0n }));
    const cell = beginCell().storeDictDirect(seats).endCell();
    const { table, provider } = tableWith('get_seats', [{ type: 'cell', value: cell.toBoc().toString('base64') }]);

    expect((await table.getSeats(provider)).get(3n)?.player.equals(PLAYER)).toBe(true);
  });

  test('architecture#4 a nullable getter value reads the toncenter null as null', async () => {
    // The real answer of `get_upkeep_state` for a table with no turn.
    const { table, provider } = tableWith('get_upkeep_state', [num(0n), NULL_ENTRY, num(0n)]);

    expect(await table.getUpkeepState(provider)).toEqual({ $: 'UpkeepState', roundId: 0n, playerOnTurn: null, turnDeadline: 0n });
  });

  test('architecture#4 a nullable getter value reads an address as the address', async () => {
    const address = beginCell().storeAddress(PLAYER).endCell().toBoc().toString('base64');
    const { table, provider } = tableWith('get_upkeep_state', [num(1n), { type: 'cell', value: address }, num(90n)]);

    expect((await table.getUpkeepState(provider)).playerOnTurn?.equals(PLAYER)).toBe(true);
  });

  test('architecture#4 a wide nullable getter value reads the toncenter nulls of no turn as null', async () => {
    // The real answer of `get_round` for a table with no turn.
    const { table, provider } = tableWith('get_round', [num(0n), ...Array<StackEntry>(5).fill(NULL_ENTRY), num(0n), num(0n)]);

    expect(await table.getRound(provider)).toEqual({ $: 'RoundView', roundId: 0n, turn: null, cursor: 0n });
  });

  test('architecture#4 a toncenter list with elements reads as the TVM pairs that end in null', async () => {
    const { provider } = tableWith('get_list', [{ type: 'list', value: [num(1n), num(2n)] }]);
    const { stack } = await provider.get('get_list', []);

    expect(stack.pop()).toEqual({
      type: 'tuple',
      items: [
        { type: 'int', value: 1n },
        { type: 'tuple', items: [{ type: 'int', value: 2n }, { type: 'null' }] }
      ]
    });
  });

  test('architecture#4 a toncenter tuple reads as a TVM tuple, also when it is empty', async () => {
    const { provider } = tableWith('get_tuples', [
      { type: 'tuple', value: [] },
      { type: 'tuple', value: [num(7n)] }
    ]);
    const { stack } = await provider.get('get_tuples', []);

    expect([stack.pop(), stack.pop()]).toEqual([
      { type: 'tuple', items: [] },
      { type: 'tuple', items: [{ type: 'int', value: 7n }] }
    ]);
  });
});
