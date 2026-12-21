import { Cell } from '@ton/core';
import type { Address } from '@ton/core';
import type { SandboxContract, SendMessageResult, TreasuryContract } from '@ton/sandbox';
import {
  DEPOSIT_FORWARD_TON,
  DEPOSIT_TON,
  JettonWallet,
  jettonWallet,
  minTon,
  testGameTable,
} from '@stdg/contracts-ts';
import type { FeeMessage, TestGameTable } from '@stdg/contracts-ts';
import type { SerialRunner } from '../serial';
import { CLIENT_VERSION, majorMinor } from '../../version';
import type { ActionResult, ChainConnection, Choice, PlayerResult } from '../types';
import type { FillerGuard } from './next-cards';
import type { SimulatedWorld } from './start';
import type { TableRegistry } from './tables';
import { walletTonRefusal } from './wallet-ton';

/** The player actions of the chain connection. */
export type PlayerActions = Pick<ChainConnection, 'deposit' | 'withdraw' | 'join' | 'leave' | 'shoot' | 'pass'>;

export interface ActionContext {
  readonly world: SimulatedWorld;
  readonly tables: TableRegistry;
  readonly run: SerialRunner;
  /** Reads the getters and gives the new snapshot to the listeners. */
  readonly publish: () => Promise<void>;
  /**
   * Runs at the end of the job of a send. With a block interval of 0, it waits for the result and
   * publishes. With blocks, it does nothing: the block job reads the state.
   */
  readonly afterSend: (settled: Promise<unknown>) => Promise<void>;
  /** Drops the filler before a Pass or a Leave of the player on turn. */
  readonly fillerGuard: FillerGuard;
}

interface Outgoing {
  readonly to: Address;
  readonly send: () => Promise<SendMessageResult>;
}

interface SendOptions {
  /**
   * The TON that the console adds to the message (demo.md *Console refusals*, kind 2). The job reads
   * it before the wallet check, so the check and the send use the same fee prices.
   */
  readonly messageTon: () => bigint;
  /** A Pass or a Leave, which ends the turn of the player on turn with no hit draw. */
  readonly endsTurn?: boolean;
  /** The round id of the turn screen of the on-turn card (demo.md *Console refusals*, kind 3). */
  readonly shownRound?: bigint;
}

type BuildMessage = (
  wallet: SandboxContract<TreasuryContract>,
  table: SandboxContract<TestGameTable>,
  messageTon: bigint,
) => Outgoing | Promise<Outgoing>;

const CHOICES: Readonly<Record<Choice, bigint>> = { high: testGameTable.Choice.High, low: testGameTable.Choice.Low };

/**
 * Creates the player actions. Each runs on the serial runner and puts its message from the wallet of
 * the player, with the minimum TON of the message, on the list of the next block. The action waits
 * for the result outside the job, then gives the logged `ActionResult` (`demo.md` *Blocks*). A table whose
 * MAJOR.MINOR differs from the console gets no message and no log entry: the action gives
 * `-1 VersionMismatch` with both versions (`demo.md` *Version mismatch*, `versioning.md` *Checks
 * of the web client*).
 * In the same serial job, before the send, the action can give a console refusal and send nothing:
 * `C6 StaleScreen` when the round id of the screen is not the current round id, then
 * `C5 WalletTonLow` when the wallet cannot pay for the message (`demo.md` *Console refusals*).
 *
 * @param context - The world, the table registry, the serial runner and the publish step.
 */
export const createPlayerActions = (context: ActionContext): PlayerActions => {
  const { world, tables, run, publish, afterSend, fillerGuard } = context;

  const walletOf = (player: string): SandboxContract<TreasuryContract> => {
    const found = world.players.find(({ name }) => name === player);
    if (found === undefined) {
      throw new Error(`Unknown player ${player}`);
    }

    return found.wallet;
  };

  const act = async (player: string, table: string, op: string, build: BuildMessage, options: SendOptions): Promise<PlayerResult> => {
    const { settled } = await run(async (): Promise<{ readonly settled: Promise<PlayerResult> }> => {
      const { endsTurn = false, shownRound } = options;
      const view = tables.view(table);
      if (!view.compatible && view.config !== null) {
        return settledNow({
          ok: false,
          code: '-1',
          name: 'VersionMismatch',
          tableVersion: majorMinor(view.config.version),
          consoleVersion: majorMinor(CLIENT_VERSION),
        });
      }
      if (shownRound !== undefined && shownRound !== view.roundId) {
        return settledNow({ ok: false, code: 'C6', name: 'StaleScreen', shown: shownRound, round: view.roundId });
      }
      const wallet = walletOf(player);
      const messageTon = options.messageTon();
      const tonLow = await walletTonRefusal(world, wallet.address, messageTon);
      if (tonLow !== null) {
        return settledNow(tonLow);
      }
      const { to, send } = await build(wallet, tables.contract(table), messageTon);
      const message = { table, from: player, to, op, send };
      // The filler guard acts only when the queue copy starts with the filler.
      if (endsTurn && tables.view(table).queueFiller) {
        // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the filler guard needs the result in the job, so its messages send at once, also with blocks
        const result = await fillerGuard(table, player, () => tables.send(message));
        await publish();

        return settledNow(result);
        // WIP end: docs/specs/demo.md Blocks
      }
      const sent = await tables.enqueue(message);
      await afterSend(sent.settled);

      return sent;
    });

    return settled;
  };

  // A result that the job already has: a console refusal, or a result of the filler guard.
  const settledNow = (result: PlayerResult): { readonly settled: Promise<PlayerResult> } => ({ settled: Promise.resolve(result) });

  // The minimum TON of a message at the fee prices of the chain at the time of the job.
  const tonOf = (message: FeeMessage) => (): bigint => minTon(message, world.feePrices());

  const toTable = (contract: SandboxContract<TestGameTable>, send: () => Promise<SendMessageResult>): Outgoing => ({
    to: contract.address,
    send,
  });

  return {
    deposit: (player, table, amount) =>
      act(player, table, 'AskToTransfer', async (wallet, contract) => {
        const walletAddress = await world.minter.getWalletAddress(wallet.address);
        const jetton = world.blockchain.openContract(JettonWallet.fromAddress(walletAddress));

        return {
          to: walletAddress,
          send: () =>
            jetton.sendAskToTransfer(wallet.getSender(), DEPOSIT_TON, {
              queryId: 0n,
              jettonAmount: amount,
              transferRecipient: contract.address,
              sendExcessesTo: wallet.address,
              customPayload: null,
              forwardTonAmount: DEPOSIT_FORWARD_TON,
              forwardPayload: jettonWallet.PayloadInline.create({ value: Cell.EMPTY.beginParse() }),
            }),
        };
      }, { messageTon: () => DEPOSIT_TON }),
    withdraw: (player, table, amount) =>
      act(player, table, 'Withdraw', (wallet, contract, ton) =>
        toTable(contract, () => contract.sendWithdraw(wallet.getSender(), ton, { amount })),
      { messageTon: tonOf('Withdraw') }),
    join: (player, table) =>
      act(player, table, 'Join', (wallet, contract, ton) =>
        toTable(contract, () => contract.sendJoin(wallet.getSender(), ton, {})),
      { messageTon: tonOf('Join') }),
    leave: (player, table) =>
      act(
        player,
        table,
        'Leave',
        (wallet, contract, ton) => toTable(contract, () => contract.sendLeave(wallet.getSender(), ton, {})),
        { messageTon: tonOf('Leave'), endsTurn: true },
      ),
    shoot: (player, table, bet, choice, shownRound) =>
      act(
        player,
        table,
        'Shoot',
        (wallet, contract, ton) =>
          toTable(contract, () =>
            contract.sendShoot(wallet.getSender(), ton, { bet, choice: choice === null ? null : CHOICES[choice] }),
          ),
        { messageTon: tonOf('Shoot'), shownRound },
      ),
    pass: (player, table, shownRound) =>
      act(
        player,
        table,
        'Pass',
        (wallet, contract, ton) => toTable(contract, () => contract.sendPass(wallet.getSender(), ton, {})),
        { messageTon: tonOf('Pass'), endsTurn: true, shownRound },
      ),
  };
};
