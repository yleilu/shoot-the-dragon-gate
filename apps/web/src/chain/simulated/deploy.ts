import { Cell, Dictionary } from '@ton/core';
import type { Address, Transaction } from '@ton/core';
import type { Blockchain, SandboxContract, SendMessageResult, TreasuryContract } from '@ton/sandbox';
import { contractCode, GameLobby, gameLobby, JettonMinter } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { CLIENT_VERSION } from '../../version';
import { mintDgs } from './jetton';

// Start funding (demo.md *Chain connection*).
export const OPERATOR_TON = 1_000_000n * UNIT;
export const MAINTAINER_TON = UNIT;
export const PLAYER_TON = 10n * UNIT;
const PLAYER_DGS = 200n * UNIT;
export const DEPLOY_TON = UNIT;

export interface FailedTransaction {
  readonly exitCode: number;
}

const failureOf = (transaction: Transaction): FailedTransaction | null => {
  const { description } = transaction;
  if (description.type !== 'generic') {
    return null;
  }
  const { computePhase, actionPhase, aborted } = description;
  if (computePhase.type === 'vm' && !computePhase.success) {
    return { exitCode: computePhase.exitCode };
  }
  if (actionPhase !== undefined && actionPhase !== null && !actionPhase.success) {
    return { exitCode: actionPhase.resultCode };
  }

  return aborted ? { exitCode: -1 } : null;
};

/**
 * The exit code of the first failed transaction of a message chain, or `null` when each succeeded.
 *
 * @param result - The result of the send.
 */
export const firstFailedTransaction = (result: SendMessageResult): FailedTransaction | null =>
  result.transactions.reduce<FailedTransaction | null>((found, transaction) => found ?? failureOf(transaction), null);

/**
 * Throws when a transaction of the message chain of a start step failed.
 *
 * @param step - The name of the step, for the error text.
 * @param result - The result of the send.
 * @returns The result.
 */
export const expectSuccess = (step: string, result: SendMessageResult): SendMessageResult => {
  const failure = firstFailedTransaction(result);
  if (failure !== null) {
    throw new Error(`The start step "${step}" failed with exit code ${failure.exitCode}`);
  }

  return result;
};

/** A version as MAJOR, MINOR and PATCH, from its text, for example `0.1.0`. */
export const parseVersion = (version: string): { readonly major: bigint; readonly minor: bigint; readonly patch: bigint } => {
  const [major = '0', minor = '0', patch = '0'] = version.split('.');

  return { major: BigInt(major), minor: BigInt(minor), patch: BigInt(patch) };
};

export interface GameDeployOptions {
  readonly blockchain: Blockchain;
  /** The wallet that deploys the contracts. It is the jetton admin. */
  readonly operator: SandboxContract<TreasuryContract>;
  /** The maintainer address that GameLobby stores. */
  readonly maintainer: Address;
  /** The player wallets that get the DGS of the start funding, in the order of the player names. */
  readonly players: readonly { readonly name: string; readonly address: Address }[];
}

/** The DGS jetton master and GameLobby after the deploy, with the result of each send of the deploy. */
export interface GameDeployment {
  readonly minter: SandboxContract<JettonMinter>;
  readonly lobby: SandboxContract<GameLobby>;
  readonly results: readonly SendMessageResult[];
}

/**
 * Deploys the DGS jetton master, mints the start DGS to each player wallet, and deploys GameLobby with
 * the version of the console. Each contract uses the code of `contracts/build`.
 *
 * @param options - The chain, the operator wallet, the maintainer address and the player wallets.
 * @returns The contracts and the result of each send. A failed step throws.
 */
export const deployGame = async (options: GameDeployOptions): Promise<GameDeployment> => {
  const { blockchain, operator, maintainer, players } = options;
  const minter = blockchain.openContract(
    JettonMinter.fromStorage(
      { totalSupply: 0n, adminAddress: operator.address, nextAdminAddress: null, metadata: Cell.EMPTY },
      { overrideContractCode: contractCode('JettonMinter') },
    ),
  );
  const results = [expectSuccess('deploy JettonMinter', await minter.sendTopUpGrams(operator.getSender(), DEPLOY_TON, {}))];
  await players.reduce(async (previous, { name, address }) => {
    await previous;
    results.push(expectSuccess(`mint DGS to ${name}`, await mintDgs({ operator, minter }, address, PLAYER_DGS)));
  }, Promise.resolve());

  const lobby = blockchain.openContract(
    GameLobby.fromStorage(
      {
        version: gameLobby.Version.create(parseVersion(CLIENT_VERSION)),
        jettonMaster: minter.address,
        maintainer,
        nextTableIndex: 0n,
        pendingOpens: Dictionary.empty(),
        openOrder: Dictionary.empty(),
      },
      { overrideContractCode: contractCode('GameLobby') },
    ),
  );
  results.push(expectSuccess('deploy GameLobby', await lobby.sendDeploy(operator.getSender(), DEPLOY_TON)));

  return { minter, lobby, results };
};
