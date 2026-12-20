import { Cell, Dictionary } from '@ton/core';
import type { Address, Message, Transaction } from '@ton/core';
import { Blockchain } from '@ton/sandbox';
import type { SandboxContract, SendMessageResult, TreasuryContract } from '@ton/sandbox';
import {
  contractCode,
  feePricesOf,
  GameLobby,
  gameLobby,
  JettonMinter,
  minTon,
  TestGameTable,
  testGameTable,
} from '@stdg/contracts-ts';
import type { FeePrices } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { CLIENT_VERSION } from '../../version';
import { mintDgs } from './jetton';

export const PLAYER_NAMES = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;

// Start funding (demo.md *Chain connection*).
const OPERATOR_TON = 1_000_000n * UNIT;
const MAINTAINER_TON = UNIT;
const PLAYER_TON = 10n * UNIT;
const PLAYER_DGS = 200n * UNIT;
const DEPLOY_TON = UNIT;

// The origin and the config of the test table (demo.md *Chain connection*). The table index is the
// largest uint64.
const TEST_TABLE_INDEX = 2n ** 64n - 1n;
const TEST_TABLE_PARAMS = { blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n } as const;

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
  /** The fee prices of the current config of the chain. A config change changes each minimum TON. */
  readonly feePrices: () => FeePrices;
}

export interface StartOptions {
  readonly nowSeconds: number;
  readonly maintainerTon?: bigint;
  /** The start TON of some player wallets, by player name. The other player wallets get 10 TON. */
  readonly playerTon?: Readonly<Partial<Record<string, bigint>>>;
  /** The version of the test table. The default is the version of the console. */
  readonly testTableVersion?: string;
  /**
   * False deploys the test table with an empty body and sends no `InitTable`, so the table is not
   * ready: its `get_version()` gives 0.0.0 (`demo.md` *Table not ready*). The default is true.
   */
  readonly initTestTable?: boolean;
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
 * The exit code of the first failed transaction of a message chain, or `null` when each succeeded.
 *
 * @param result - The result of the send.
 */
export const firstFailedTransaction = (result: SendMessageResult): FailedTransaction | null =>
  result.transactions.reduce<FailedTransaction | null>((found, transaction) => found ?? failureOf(transaction), null);

const expectSuccess = (step: string, result: SendMessageResult): void => {
  const failure = firstFailedTransaction(result);
  if (failure !== null) {
    throw new Error(`The start step "${step}" failed with exit code ${failure.exitCode}`);
  }
};

const parseVersion = (version: string): { readonly major: bigint; readonly minor: bigint; readonly patch: bigint } => {
  const [major = '0', minor = '0', patch = '0'] = version.split('.');

  return { major: BigInt(major), minor: BigInt(minor), patch: BigInt(patch) };
};

// The deploy data of the test table: the origin, the initial state of contracts/table.md, Storage
// layout, and an empty next-card queue (contracts/test-table.md, Deploys).
const testTableStorage = (origin: testGameTable.TableOrigin): Parameters<typeof TestGameTable.fromStorage>[0] => ({
  origin,
  config: null,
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
      shoe: testGameTable.Shoe.create({ cardsLeft: 0n, counts: 0n }),
    }),
  },
  nextCards: Cell.EMPTY,
});

const OP_BITS = 32;

/** True when the message chain holds a `TableReady` to `lobby`. */
const holdsTableReady = (result: SendMessageResult, lobby: Address): boolean =>
  result.transactions.some(({ inMessage }) => {
    if (inMessage === undefined || inMessage === null || !isTo(inMessage, lobby)) {
      return false;
    }
    const body = inMessage.body.beginParse();

    return body.remainingBits >= OP_BITS && body.preloadUint(OP_BITS) === testGameTable.TableReady.PREFIX;
  });

/**
 * Creates the `@ton/sandbox` chain, the wallets with their start funding, the jetton, GameLobby
 * and the test table.
 *
 * @param options - `nowSeconds` is the first chain time. `maintainerTon` replaces the 1 TON of the maintainer
 *   wallet. `playerTon` replaces the 10 TON of the player wallets that it names. `testTableVersion`
 *   replaces the version of the test table. `initTestTable` false leaves the test table not ready.
 */
export const startSimulated = async (options: StartOptions): Promise<SimulatedWorld> => {
  const { nowSeconds, maintainerTon = MAINTAINER_TON, playerTon = {}, testTableVersion = CLIENT_VERSION, initTestTable = true } = options;
  const blockchain = await Blockchain.create();
  blockchain.now = nowSeconds;

  const operator = await blockchain.treasury('operator', { balance: OPERATOR_TON });
  const maintainer = await blockchain.treasury('maintainer', { balance: maintainerTon });
  const players = await Promise.all(
    PLAYER_NAMES.map(async (name) => ({
      name,
      wallet: await blockchain.treasury(name, { balance: playerTon[name] ?? PLAYER_TON }),
    })),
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

  const feePrices = (): FeePrices => feePricesOf(blockchain.config);
  // The deploy wallet is the lobby of the origin of the test table. It sends the InitTable and gets the TableReady.
  const origin = testGameTable.TableOrigin.create({ lobby: operator.address, tableIndex: TEST_TABLE_INDEX });
  const config = testGameTable.TableConfig.create({
    version: testGameTable.Version.create(parseVersion(testTableVersion)),
    jettonMaster: minter.address,
    maintainer: maintainer.address,
    ...TEST_TABLE_PARAMS,
  });
  const testTable = blockchain.openContract(
    TestGameTable.fromStorage(testTableStorage(origin), { overrideContractCode: contractCode('TestGameTable') }),
  );
  if (initTestTable) {
    const init = await testTable.sendInitTable(operator.getSender(), minTon('InitTable', feePrices()), { config: { ref: config } });
    expectSuccess('deploy the test table', init);
    if (!holdsTableReady(init, operator.address)) {
      throw new Error('The test table sent no TableReady to the deploy wallet');
    }
  } else {
    expectSuccess('deploy the test table with an empty body', await testTable.sendDeploy(operator.getSender(), DEPLOY_TON));
  }

  return { blockchain, operator, maintainer, players, minter, lobby, testTable, feePrices };
};
