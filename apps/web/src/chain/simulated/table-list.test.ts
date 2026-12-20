import { describe, expect, test } from 'bun:test';
import { internal } from '@ton/sandbox';
import { GameLobby, gameLobby, GameTable, minTon } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import type { TableParamsInput } from '../types';
import { isTo } from './start';
import { openSent, startTestChain, walletOf } from './support';
import { readLobbyTables } from './table-list';

const createParams = (overrides: Partial<TableParamsInput> = {}): TableParamsInput => ({
  blind: UNIT,
  turnTime: 30,
  deckCount: 1,
  minPlayers: 2,
  maxSeats: 6,
  ...overrides,
});

describe('the lobby table list', () => {
  test('demo#2 the lobby table list after two opens and one refused open holds the two tables in table index order', async () => {
    const { chain, world } = await startTestChain();

    const first = await openSent(chain, 'Carol', createParams());
    const refused = await openSent(chain, 'Dave', createParams({ deckCount: 0 }));
    const second = await openSent(chain, 'Erin', createParams({ maxSeats: 4 }));
    const list = await readLobbyTables(world);

    const addresses = await Promise.all([0n, 1n].map((index) => world.lobby.getTableAddress(index)));
    expect(list.map(({ index }) => index)).toEqual([0n, 1n]);
    expect(list.map(({ address }) => address.toRawString())).toEqual(addresses.map((address) => address.toRawString()));
    expect(first).toMatchObject({ queryId: 1n, result: { ok: true, table: addresses[0]?.toRawString() } });
    expect(refused).toMatchObject({ queryId: 2n, result: { ok: false, exitCode: 1000, name: 'DeckCount' } });
    expect(second).toMatchObject({ queryId: 3n, result: { ok: true, table: addresses[1]?.toRawString() } });
    expect(chain.snapshot().tables.map(({ label, address }) => ({ label, address }))).toEqual([
      { label: 'Test table', address: world.testTable.address.toRawString() },
      { label: 'Table #0', address: addresses[0]?.toRawString() },
      { label: 'Table #1', address: addresses[1]?.toRawString() },
    ]);
  });

  test('demo#2 a table with a config and no table wallet is not in the list', async () => {
    const { world } = await startTestChain();
    const wallet = walletOf(world, 'Carol');
    const address = await world.lobby.getTableAddress(0n);
    const body = GameLobby.createCellOfOpenTable({
      queryId: 1n,
      params: gameLobby.TableParams.create({ blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n }),
    });
    const value = minTon('OpenTable', world.feePrices());
    const steps = await world.blockchain.sendMessageIter(internal({ from: wallet.address, to: world.lobby.address, value, body }));

    // Run the transactions up to the deploy transaction of the table. The RequestWalletAddress of the table waits.
    const deployed = async (): Promise<void> => {
      const step = await steps.next();
      if (step.done === true) {
        throw new Error('The open ended before the deploy transaction of the table');
      }
      const { inMessage } = step.value;
      if (inMessage === undefined || inMessage === null || !isTo(inMessage, address)) {
        await deployed();
      }
    };
    await deployed();
    const table = world.blockchain.openContract(GameTable.fromAddress(address));
    const waiting = await readLobbyTables(world);
    const config = await table.getConfig();
    const tableWallet = await table.getTableWallet();
    const rest = async (): Promise<void> => {
      if ((await steps.next()).done !== true) {
        await rest();
      }
    };
    await rest();
    const ready = await readLobbyTables(world);

    expect(config).not.toBeNull();
    expect(tableWallet).toBeNull();
    expect(waiting).toEqual([]);
    expect(ready.map(({ index, address: listed }) => ({ index, address: listed.toRawString() }))).toEqual([
      { index: 0n, address: address.toRawString() },
    ]);
  });
});
