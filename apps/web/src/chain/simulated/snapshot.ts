import type { Address } from '@ton/core';
import { JettonWallet, timeoutReserve } from '@stdg/contracts-ts';
import { maintainerState } from '../../game/maintainer-state';
import type { ChainSnapshot, OpenLogEntry, PendingOpen, PlayerView, TableView } from '../types';
import type { SimulatedWorld } from './start';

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

/**
 * Reads one snapshot of the simulated chain: the wallets through the getters, and the table views
 * that the table registry read after the job.
 *
 * @param world - The simulated world.
 * @param timeOffset - The time offset of the chain time control.
 * @param tables - The table views, the test table first.
 * @param timeoutsSent - The number of Timeouts that the simulated maintainer sent.
 * @param openLog - Each open with a result, newest first.
 * @param pendingOpen - The last open while it waits for its result, or `null`.
 */
export const readSnapshot = async (
  world: SimulatedWorld,
  timeOffset: number,
  tables: readonly TableView[],
  timeoutsSent: number,
  openLog: readonly OpenLogEntry[],
  pendingOpen: PendingOpen | null,
): Promise<ChainSnapshot> => {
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
      timeoutsSent,
      state: maintainerState(maintainerTon, timeoutReserve(world.feePrices())),
    },
    tables,
    openLog,
    pendingOpen,
    // WIP not final: docs/specs/demo.md Disabled controls, tracked in M4 — the spec has no disabled state before the first console message
    connecting: false,
    // WIP end: docs/specs/demo.md Disabled controls
  };
};
