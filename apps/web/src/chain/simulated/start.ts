import { Cell, Dictionary } from '@ton/core';
import type { Address, Message, Transaction } from '@ton/core';
import { Blockchain } from '@ton/sandbox';
import type { SandboxContract, SendMessageResult, TreasuryContract } from '@ton/sandbox';
import { contractCode, GameLobby, gameLobby, JettonMinter, TestGameTable, testGameTable } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { CLIENT_VERSION } from '../../version';
import { mintDgs } from './jetton';

export const PLAYER_NAMES = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;

// Start funding (demo.md, Chain connection, and the plan rulings 3 and 4).
const OPERATOR_TON = 1_000_000n * UNIT;
const MAINTAINER_TON = UNIT;
const PLAYER_TON = 10n * UNIT;
const PLAYER_DGS = 200n * UNIT;
const DEPLOY_TON = UNIT;

// The test table config (ruling 3). The lobby never reaches this table index.
const TEST_TABLE_INDEX = 2n ** 64n - 1n;
const TEST_TABLE_PARAMS = { blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n } as const;
const CARD_VALUES = 52;
const COUNT_BITS = 4n;
const OP_BITS = 32;

export interface SimulatedPlayer {
  readonly name: string;
  readonly wallet: SandboxContract<TreasuryContract>;
}

/** The contracts and the wallets of the simulated chain after the start. */
export interface SimulatedWorld {
  readonly blockchain: Blockchain;
  readonly operator: SandboxContract<TreasuryContract>;
  readonly maintainer: SandboxContract<TreasuryContract>;
  readonly players: readonly SimulatedPlayer[];
  readonly minter: SandboxContract<JettonMinter>;
  readonly lobby: SandboxContract<GameLobby>;
  readonly testTable: SandboxContract<TestGameTable>;
}

export interface StartOptions {
  readonly nowSeconds: number;
  readonly maintainerTon?: bigint;
  /** The version of the test table. The default is the version of the console. */
  readonly testTableVersion?: string;
}

export interface FailedTransaction {
  readonly exitCode: number;
}

/** True when `message` is an internal message to `address`. */
export const isTo = (message: Message, address: Address): boolean => {
  const { info } = message;

  return info.type === 'internal' && info.dest.equals(address);
};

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
 * True for the refusal of the jetton master: a table returns the excess of the wallet reply to the
 * jetton master with ReturnExcessesBack, and the jetton master fails it with 0xFFFF. The message does
 * not bounce, so the refusal changes no state of a table or a player.
 */
export const isExcessRefusal = (transaction: Transaction, minter: Address): boolean => {
  const { inMessage } = transaction;
  if (inMessage === undefined || inMessage === null || !isTo(inMessage, minter)) {
    return false;
  }
  const body = inMessage.body.beginParse();

  return body.remainingBits >= OP_BITS && body.loadUint(OP_BITS) === testGameTable.ReturnExcessesBack.PREFIX;
};

/**
 * The exit code of the first failed transaction of a message chain, or `null` when each succeeded.
 *
 * @param result - The result of the send.
 * @param ignore - Returns true for a failed transaction that does not count.
 */
export const firstFailedTransaction = (
  result: SendMessageResult,
  ignore: (transaction: Transaction) => boolean = () => false,
): FailedTransaction | null =>
  result.transactions
    .filter((transaction) => !ignore(transaction))
    .reduce<FailedTransaction | null>((found, transaction) => found ?? failureOf(transaction), null);

const expectSuccess = (
  step: string,
  result: SendMessageResult,
  ignore?: (transaction: Transaction) => boolean,
): void => {
  const failure = firstFailedTransaction(result, ignore);
  if (failure !== null) {
    throw new Error(`The start step "${step}" failed with exit code ${failure.exitCode}`);
  }
};

const parseVersion = (version: string): { readonly major: bigint; readonly minor: bigint; readonly patch: bigint } => {
  const [major = '0', minor = '0', patch = '0'] = version.split('.');

  return { major: BigInt(major), minor: BigInt(minor), patch: BigInt(patch) };
};

const fullShoeCounts = (deckCount: bigint): bigint =>
  Array.from({ length: CARD_VALUES }).reduce<bigint>((counts) => (counts << COUNT_BITS) | deckCount, 0n);

// The deploy data of the test table: the initial state of contracts/table.md, Storage layout, and
// an empty next-card queue (contracts/test-cards.tolk, testTableInitialRoot).
const testTableStorage = (
  config: testGameTable.TableConfig,
): Parameters<typeof TestGameTable.fromStorage>[0] => ({
  config: { ref: config },
  ledger: {
    ref: testGameTable.Ledger.create({
      tableWallet: null,
      balances: Dictionary.empty(),
      pot: 0n,
      acceptedTotal: 0n,
      withdrawnTotal: 0n,
      nextQueryId: 0n,
      withdrawsInFlight: Dictionary.empty(),
    }),
  },
  game: {
    ref: testGameTable.GameState.create({
      seats: Dictionary.empty(),
      nextSeatKey: 1n,
      cursor: 0n,
      roundId: 0n,
      turn: null,
      shoe: testGameTable.Shoe.create({
        cardsLeft: config.deckCount * BigInt(CARD_VALUES),
        counts: fullShoeCounts(config.deckCount),
      }),
    }),
  },
  nextCards: Cell.EMPTY,
});

/**
 * Creates the `@ton/sandbox` chain, the wallets with their start funding, the jetton, GameLobby
 * and the test table.
 *
 * @param options - `nowSeconds` is the first chain time. `maintainerTon` replaces the 1 TON of the maintainer
 *   wallet. `testTableVersion` replaces the version of the test table.
 */
export const startSimulated = async (options: StartOptions): Promise<SimulatedWorld> => {
  const { nowSeconds, maintainerTon = MAINTAINER_TON, testTableVersion = CLIENT_VERSION } = options;
  const blockchain = await Blockchain.create();
  blockchain.now = nowSeconds;

  const operator = await blockchain.treasury('operator', { balance: OPERATOR_TON });
  const maintainer = await blockchain.treasury('maintainer', { balance: maintainerTon });
  const players = await Promise.all(
    PLAYER_NAMES.map(async (name) => ({ name, wallet: await blockchain.treasury(name, { balance: PLAYER_TON }) })),
  );

  const minter = blockchain.openContract(
    JettonMinter.fromStorage(
      { totalSupply: 0n, adminAddress: operator.address, nextAdminAddress: null, metadata: Cell.EMPTY },
      { overrideContractCode: contractCode('JettonMinter') },
    ),
  );
  expectSuccess('deploy JettonMinter', await minter.sendTopUpGrams(operator.getSender(), DEPLOY_TON, {}));
  await players.reduce(async (previous, { name, wallet }) => {
    await previous;
    expectSuccess(`mint DGS to ${name}`, await mintDgs({ operator, minter }, wallet.address, PLAYER_DGS));
  }, Promise.resolve());

  const version = parseVersion(CLIENT_VERSION);
  const lobby = blockchain.openContract(
    GameLobby.fromStorage(
      {
        version: gameLobby.Version.create(version),
        jettonMaster: minter.address,
        maintainer: maintainer.address,
        nextTableIndex: 0n,
        pendingOpens: Dictionary.empty(),
        openOrder: Dictionary.empty(),
      },
      { overrideContractCode: contractCode('GameLobby') },
    ),
  );
  expectSuccess('deploy GameLobby', await lobby.sendDeploy(operator.getSender(), DEPLOY_TON));

  const config = testGameTable.TableConfig.create({
    version: testGameTable.Version.create(parseVersion(testTableVersion)),
    origin: { ref: testGameTable.TableOrigin.create({ lobby: lobby.address, tableIndex: TEST_TABLE_INDEX }) },
    jettonMaster: minter.address,
    maintainer: maintainer.address,
    ...TEST_TABLE_PARAMS,
  });
  const testTable = blockchain.openContract(
    TestGameTable.fromStorage(testTableStorage(config), { overrideContractCode: contractCode('TestGameTable') }),
  );
  const init = await testTable.sendInitTable(operator.getSender(), DEPLOY_TON, {});
  expectSuccess('deploy the test table', init, (transaction) => isExcessRefusal(transaction, minter.address));
  if ((await testTable.getTableWallet()) === null) {
    throw new Error('The test table has no table wallet after the start');
  }

  return { blockchain, operator, maintainer, players, minter, lobby, testTable };
};
