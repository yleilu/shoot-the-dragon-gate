import type { Address } from '@ton/core';
import { GameTable } from '@stdg/contracts-ts';
import type { SimulatedWorld } from './start';

/** One open table of the lobby. */
export interface LobbyTable {
  readonly index: bigint;
  readonly address: Address;
}

// A table address with no account, with no code or with no table wallet is not an open table.
const isOpenTable = async (world: SimulatedWorld, address: Address): Promise<boolean> => {
  const { accountState } = await world.blockchain.getContract(address);
  if (accountState === undefined || accountState.type !== 'active') {
    return false;
  }
  const { code } = accountState.state;
  if (code === undefined || code === null) {
    return false;
  }

  return (await world.blockchain.openContract(GameTable.fromAddress(address)).getTableWallet()) !== null;
};

/**
 * Reads the open tables of the lobby with the getters only, in table index order
 * (`contracts/lobby.md` *Table list*): `get_next_table_index()`, then `get_table_address(index)` for
 * each index below it, then `get_table_wallet()` of each table.
 *
 * @param world - The simulated world with the lobby.
 */
export const readLobbyTables = async (world: SimulatedWorld): Promise<readonly LobbyTable[]> => {
  const { lobby } = world;
  const next = await lobby.getNextTableIndex();
  const tables = await Promise.all(
    Array.from({ length: Number(next) }, async (_, position) => {
      const index = BigInt(position);
      const address = await lobby.getTableAddress(index);

      return (await isOpenTable(world, address)) ? [{ index, address }] : [];
    }),
  );

  return tables.flat();
};
