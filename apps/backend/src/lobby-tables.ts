import { Address } from '@ton/core';
import { GameLobby } from '@stdg/contracts-ts/src/gen/GameLobby.gen';
import { GameTable } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { getterProvider } from './reads';
import { TonApiError } from './ton-api';
import type { TonApi } from './ton-api';

/** The tables whose `TableOpened` event the backend knows (architecture.md, *Player message relay*, step 5). */
export interface KnownOpenTables {
  /**
   * True when the backend knows the `TableOpened` event of the table. It makes no TON request.
   *
   * @param address - The raw table address.
   */
  has(address: string): Promise<boolean>;
}

/** The result of a target check: a known open table, a table that the getter steps confirm, or a refusal. */
export type TargetCheck = 'known' | 'checked' | 'refused';

/**
 * The cache of the tables that GameLobby deployed (architecture.md, *Player message relay*). A target in
 * the cache passes the check with no request. Each other target gets the 3 getter steps one time.
 */
export class LobbyTableCache {
  private readonly tables = new Set<string>();
  private readonly lobby: Address;

  /** @param lobby - The GameLobby address. */
  constructor(lobby: Address) {
    this.lobby = lobby;
  }

  /**
   * True when the table is in the cache.
   *
   * @param address - The raw table address.
   */
  has(address: string): boolean {
    return this.tables.has(address);
  }

  /**
   * Adds a table that GameLobby deployed.
   *
   * @param address - The raw table address.
   */
  add(address: string): void {
    this.tables.add(address);
  }

  /**
   * Checks that a target is a table that GameLobby deployed. A known `TableOpened` event and the cache
   * need no TON request. Else the check reads `get_origin()` of the target, then
   * `get_table_address(origin.index)` and `get_next_table_index()` of GameLobby, and caches a pass.
   *
   * @param address - The raw target address.
   * @param api - The TON HTTP API client.
   * @param known - The tables whose `TableOpened` event the backend knows.
   * @returns `known`, `checked` or `refused`. A failed request to the TON HTTP API throws `TonApiError`.
   */
  async checkTarget(address: string, api: TonApi, known: KnownOpenTables): Promise<TargetCheck> {
    if (await known.has(address)) {
      return 'known';
    }
    if (this.tables.has(address)) {
      return 'checked';
    }

    const lobby = GameLobby.fromAddress(this.lobby);
    const lobbyProvider = getterProvider(api, this.lobby.toRawString());
    try {
      // A target with no account or no code fails its getter, so the check fails.
      const { tableIndex } = await GameTable.fromAddress(Address.parse(address)).getOrigin(getterProvider(api, address));
      const tableAddress = await lobby.getTableAddress(lobbyProvider, tableIndex);
      if (!tableAddress.equals(Address.parse(address))) {
        return 'refused';
      }
      if (tableIndex >= (await lobby.getNextTableIndex(lobbyProvider))) {
        return 'refused';
      }
    } catch (error) {
      if (error instanceof TonApiError) {
        throw error;
      }

      return 'refused';
    }

    this.tables.add(address);

    return 'checked';
  }
}

/**
 * Reads the lobby table list with the getters only (contracts/lobby.md, *Table list*): each index below
 * `get_next_table_index()` whose table gives an address from `get_table_wallet()`.
 *
 * @param api - The TON HTTP API client.
 * @param lobby - The GameLobby address.
 * @returns The raw address of each open table, in the order of the indexes. A failed request to the TON HTTP API throws `TonApiError`.
 */
export const readLobbyTableList = async (api: TonApi, lobby: Address): Promise<string[]> => {
  const contract = GameLobby.fromAddress(lobby);
  const provider = getterProvider(api, lobby.toRawString());
  const next = await contract.getNextTableIndex(provider);
  const open: string[] = [];
  for (let index = 0n; index < next; index += 1n) {
    const table = await contract.getTableAddress(provider, index);
    // A table with no account, no code or no table wallet is not an open table.
    const wallet = await GameTable.fromAddress(table)
      .getTableWallet(getterProvider(api, table.toRawString()))
      .catch((error: unknown) => {
        if (error instanceof TonApiError) {
          throw error;
        }

        return null;
      });
    if (wallet !== null) {
      open.push(table.toRawString());
    }
  }

  return open;
};
