import type { Address } from '@ton/core';
import { UNIT } from '../../game/format';
import type { ConsoleRefusal } from '../types';
import type { SimulatedWorld } from './start';

/** The TON that a player wallet keeps for its own fees when it sends a message (demo.md *Terms*). */
export const WALLET_FEE_RESERVE = UNIT / 100n;

/**
 * The check of the wallet TON before a send from a player wallet (demo.md *Console refusals*,
 * kind 2). Gives `C5 WalletTonLow` when the TON balance of the wallet is less than the TON of the
 * message plus the wallet fee reserve, else `null`.
 *
 * @param world - The simulated world.
 * @param wallet - The address of the player wallet.
 * @param messageTon - The TON that the console adds to the message.
 */
export const walletTonRefusal = async (world: SimulatedWorld, wallet: Address, messageTon: bigint): Promise<ConsoleRefusal | null> => {
  const { balance } = await world.blockchain.getContract(wallet);

  return balance < messageTon + WALLET_FEE_RESERVE ? { ok: false, code: 'C5', name: 'WalletTonLow', ton: balance, messageTon } : null;
};
