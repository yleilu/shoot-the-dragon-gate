import type { Address } from '@ton/core';
import { JettonWallet, TIMEOUT_RESERVE } from '@stdg/contracts-ts';
import { maintainerState } from '../../game/maintainer-state';
import { fullShoe } from '../../game/shoe-copy';
import { CLIENT_VERSION } from '../../version';
import type { ChainSnapshot, PlayerView, TableView } from '../types';
import type { SimulatedWorld } from './start';

const TEST_TABLE_LABEL = 'Test table';

const tonOf = async (world: SimulatedWorld, address: Address): Promise<bigint> => {
  const contract = await world.blockchain.getContract(address);

  return contract.balance;
};

const dgsOf = async (world: SimulatedWorld, owner: Address): Promise<bigint> => {
  const { blockchain, minter } = world;
  const walletAddress = await minter.getWalletAddress(owner);
  const { accountState } = await blockchain.getContract(walletAddress);
  if (accountState === undefined || accountState.type !== 'active') {
    return 0n;
  }
  const { jettonBalance } = await blockchain.openContract(JettonWallet.fromAddress(walletAddress)).getWalletData();

  return jettonBalance;
};

const readPlayers = (world: SimulatedWorld): Promise<PlayerView[]> =>
  Promise.all(
    world.players.map(async ({ name, wallet }) => ({
      name,
      address: wallet.address.toRawString(),
      ton: await tonOf(world, wallet.address),
      dgs: await dgsOf(world, wallet.address),
    })),
  );

const readTestTable = async (world: SimulatedWorld): Promise<TableView> => {
  const { testTable } = world;
  const config = await testTable.getConfig();
  const { cardsLeft } = await testTable.getShoe();
  const { major, minor, patch } = config.version;
  const version = `${major}.${minor}.${patch}`;
  const deckCount = Number(config.deckCount);

  return {
    address: testTable.address.toRawString(),
    isTestTable: true,
    label: TEST_TABLE_LABEL,
    config: {
      blind: config.blind,
      turnTime: Number(config.turnTime),
      deckCount,
      minPlayers: Number(config.minPlayers),
      maxSeats: Number(config.maxSeats),
      version,
    },
    compatible: version === CLIENT_VERSION,
    cardsLeft: Number(cardsLeft),
    // WIP not final: docs/specs/demo.md Code location, tracked in M3 — the table view reads only the config and the shoe getters, Task 7 reads the other getters and the events
    seats: [],
    balances: new Map(),
    pot: 0n,
    potNumber: 0,
    lastPotChange: null,
    roundId: 0n,
    turn: null,
    history: [],
    shoeCopy: fullShoe(deckCount),
    queueCopy: [],
    lastTimeout: null,
    // WIP end: docs/specs/demo.md Code location
  };
};

/** Reads one snapshot of the simulated chain through the getters. */
export const readSnapshot = async (world: SimulatedWorld, timeOffset: number): Promise<ChainSnapshot> => {
  const { blockchain, maintainer } = world;
  const maintainerTon = await tonOf(world, maintainer.address);

  return {
    mode: 'simulated',
    chainTime: blockchain.now ?? 0,
    timeOffset,
    players: await readPlayers(world),
    maintainer: {
      address: maintainer.address.toRawString(),
      ton: maintainerTon,
      timeoutsSent: 0,
      state: maintainerState(maintainerTon, TIMEOUT_RESERVE),
    },
    tables: [await readTestTable(world)],
    openLog: [],
  };
};
