import type { Address } from '@ton/core';
import { UNIT } from '../../game/format';
import type { TestControls } from '../types';
import type { ActionContext } from './actions';
import { mintDgs } from './jetton';

export type Faucets = Pick<TestControls, 'faucetTon' | 'faucetDgs' | 'faucetMaintainer'>;

// Console design values (demo.md, Test controls).
const FAUCET_TON = 10n * UNIT;
const FAUCET_DGS = 100n * UNIT;
// A TON transfer has an empty body, so it has no struct name. The log uses this name.
const TON_TRANSFER = 'TonTransfer';
const MINT = 'MintNewJettons';

/**
 * Creates the faucets of the test controls. Each runs on the serial runner, sends from `operator`
 * and logs the message. The maintainer faucet only adds TON to the maintainer wallet.
 *
 * @param context - The world, the table registry, the serial runner and the publish step.
 */
export const createFaucets = (context: ActionContext): Faucets => {
  const { world, tables, run, publish } = context;
  const { operator, minter } = world;

  const walletOf = (player: string): Address => {
    const found = world.players.find(({ name }) => name === player);
    if (found === undefined) {
      throw new Error(`Unknown player ${player}`);
    }

    return found.wallet.address;
  };

  const sendTon = (to: Address) =>
    run(async () => {
      const result = await tables.sendOther({
        from: 'operator',
        to,
        op: TON_TRANSFER,
        send: () => operator.send({ to, value: FAUCET_TON, bounce: false }),
      });
      await publish();

      return result;
    });

  return {
    faucetTon: (player) => sendTon(walletOf(player)),
    faucetDgs: (player) =>
      run(async () => {
        const result = await tables.sendOther({
          from: 'operator',
          to: minter.address,
          op: MINT,
          send: () => mintDgs({ operator, minter }, walletOf(player), FAUCET_DGS),
        });
        await publish();

        return result;
      }),
    faucetMaintainer: () => sendTon(world.maintainer.address),
  };
};
