import type { Address } from '@ton/core';
import { UNIT } from '../../game/format';
import type { ActionResult, TestControls } from '../types';
import type { ActionContext } from './actions';
import { mintDgs } from './jetton';
import type { LoggedSend } from './tables';

export type Faucets = Pick<TestControls, 'faucetTon' | 'faucetDgs' | 'faucetMaintainer'>;

// Console design values (demo.md, Test controls).
const FAUCET_TON = 10n * UNIT;
const FAUCET_DGS = 100n * UNIT;
// A TON transfer has an empty body, so it has no struct name. The log uses this name.
const TON_TRANSFER = 'TonTransfer';
const MINT = 'MintNewJettons';

/**
 * Creates the faucets of the test controls. Each runs on the serial runner and puts its message from
 * `operator` on the list of the next block. It waits for the result outside the job and logs the
 * message (`demo.md` *Blocks*). The maintainer faucet only adds TON to the maintainer wallet.
 *
 * @param context - The world, the table registry, the serial runner and the step after a send.
 */
export const createFaucets = (context: ActionContext): Faucets => {
  const { world, tables, run, afterSend } = context;
  const { operator, minter } = world;

  const walletOf = (player: string): Address => {
    const found = world.players.find(({ name }) => name === player);
    if (found === undefined) {
      throw new Error(`Unknown player ${player}`);
    }

    return found.wallet.address;
  };

  const sendFaucet = async (message: LoggedSend): Promise<ActionResult> => {
    const { settled } = await run(async () => {
      const sent = await tables.enqueue(message);
      await afterSend(sent.settled);

      return sent;
    });

    return settled;
  };

  const sendTon = (to: Address): Promise<ActionResult> =>
    sendFaucet({ from: 'operator', to, op: TON_TRANSFER, send: () => operator.send({ to, value: FAUCET_TON, bounce: false }) });

  return {
    faucetTon: (player) => sendTon(walletOf(player)),
    faucetDgs: (player) =>
      sendFaucet({
        from: 'operator',
        to: minter.address,
        op: MINT,
        send: () => mintDgs({ operator, minter }, walletOf(player), FAUCET_DGS),
      }),
    faucetMaintainer: () => sendTon(world.maintainer.address),
  };
};
