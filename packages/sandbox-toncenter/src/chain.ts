import { Address, beginCell, Cell, loadMessage, storeMessage } from '@ton/core';
import type { Message, Transaction } from '@ton/core';
import { Blockchain } from '@ton/sandbox';
import type { SendMessageResult } from '@ton/sandbox';
import { deployGame, MAINTAINER_TON, OPERATOR_TON, PLAYER_TON } from '../../../apps/web/src/chain/simulated/deploy';
import { testnetWalletOf } from './keys';
import type { TestKeyExport } from './keys';

/** The transaction form of toncenter API v3, as `RawTransaction` of `apps/backend/src/ton-api.ts` reads it. */
export interface RawTransaction {
  readonly hash: string;
  readonly lt: string;
  readonly now: number;
  readonly in_msg: { readonly hash: string; readonly source: string | null; readonly message_content: { readonly body: string } } | null;
  readonly description: {
    readonly aborted: boolean;
    readonly compute_ph: { readonly success: boolean; readonly exit_code?: number };
    readonly action?: { readonly result_code: number };
  };
  readonly out_msgs: readonly {
    readonly created_lt: string;
    readonly destination: string | null;
    readonly message_content: { readonly body: string };
  }[];
}

/** A transaction of a trace, with the raw address of its account. */
export type TraceTransaction = RawTransaction & { readonly account: string };

/**
 * The random seed of the chain (`testing.md`, *Cards and seeds*). A seed of 32 zero bytes, the default
 * of `@ton/sandbox`, makes the emulator use new random bytes for each transaction.
 */
const RANDOM_SEED = Buffer.alloc(32, 1);

const base64 = (cell: Cell): string => cell.toBoc().toString('base64');

/** The hash of a message as base64: the one form of `message_hash`, `in_msg.hash` and `msg_hash`. */
export const messageHash = (message: Message): string => beginCell().store(storeMessage(message)).endCell().hash().toString('base64');

const rawAddress = (hash: bigint): string => `0:${hash.toString(16).padStart(64, '0')}`;

const descriptionOf = (transaction: Transaction): RawTransaction['description'] => {
  const { description } = transaction;
  if (description.type !== 'generic') {
    return { aborted: false, compute_ph: { success: true } };
  }
  const { aborted, computePhase, actionPhase } = description;

  return {
    aborted,
    compute_ph: computePhase.type === 'vm' ? { success: computePhase.success, exit_code: computePhase.exitCode } : { success: false },
    ...(actionPhase === undefined || actionPhase === null ? {} : { action: { result_code: actionPhase.resultCode } }),
  };
};

const rawTransactionOf = (transaction: Transaction): TraceTransaction => {
  const { inMessage } = transaction;

  return {
    account: rawAddress(transaction.address),
    hash: transaction.hash().toString('base64'),
    lt: transaction.lt.toString(),
    now: transaction.now,
    in_msg:
      inMessage === undefined || inMessage === null
        ? null
        : {
            hash: messageHash(inMessage),
            source: inMessage.info.type === 'internal' ? inMessage.info.src.toRawString() : null,
            message_content: { body: base64(inMessage.body) },
          },
    description: descriptionOf(transaction),
    out_msgs: [...transaction.outMessages.values()].map(({ info, body }) => ({
      created_lt: info.type === 'external-in' ? '0' : info.createdLt.toString(),
      destination: info.type === 'internal' ? info.dest.toRawString() : null,
      message_content: { body: base64(body) },
    })),
  };
};

/**
 * One `@ton/sandbox` chain with the compiled contracts of `contracts/build`, and a record of each
 * transaction. The sandbox has no history read, so the record is the source of `/transactions` and
 * `/traces`.
 */
export class SandboxChain {
  readonly blockchain: Blockchain;
  readonly lobbyAddress: string;
  readonly jettonMasterAddress: string;
  private readonly byAccount = new Map<string, TraceTransaction[]>();
  private readonly traceOf = new Map<string, readonly TraceTransaction[]>();

  private constructor(blockchain: Blockchain, lobby: Address, jettonMaster: Address) {
    this.blockchain = blockchain;
    this.lobbyAddress = lobby.toRawString();
    this.jettonMasterAddress = jettonMaster.toRawString();
  }

  /**
   * Creates the chain at the wall-clock time and seeds it: the DGS jetton master and GameLobby with the
   * maintainer of `maintainerSecretKey`, the start TON of the maintainer wallet and of each player
   * wallet, and the start DGS of each player wallet.
   *
   * @param keys - The test player wallets.
   * @param maintainerSecretKey - The ed25519 secret key of the maintainer wallet as hex.
   */
  static async seed(keys: TestKeyExport, maintainerSecretKey: string): Promise<SandboxChain> {
    const blockchain = await Blockchain.create();
    blockchain.random = RANDOM_SEED;
    blockchain.now = Math.floor(Date.now() / 1000);
    const operator = await blockchain.treasury('operator', { balance: OPERATOR_TON });
    const maintainer = testnetWalletOf(maintainerSecretKey).contract.address;
    const players = keys.wallets.map(({ address }, index) => ({ name: `player ${index + 1}`, address: Address.parse(address) }));
    const funding = [{ address: maintainer, value: MAINTAINER_TON }, ...players.map(({ address }) => ({ address, value: PLAYER_TON }))];
    // A transfer to an account with no code is an aborted transaction with a skipped compute phase, so
    // the funding steps have no success check. The adapter tests read each funded balance.
    const fundingResults = await funding.reduce<Promise<SendMessageResult[]>>(async (previous, { address, value }) => {
      const results = await previous;
      results.push(await operator.send({ to: address, value, bounce: false }));

      return results;
    }, Promise.resolve([]));
    const { minter, lobby, results } = await deployGame({ blockchain, operator, maintainer, players });
    const chain = new SandboxChain(blockchain, lobby.address, minter.address);
    [...fundingResults, ...results].forEach((result) => chain.record(result));

    return chain;
  }

  /** Sets the chain time to the wall-clock second. */
  followClock(): number {
    const now = Math.floor(Date.now() / 1000);
    this.blockchain.now = now;

    return now;
  }

  /**
   * Applies an external message to the chain and records its transactions as one trace.
   *
   * @param boc - The message as a base64 BOC.
   * @returns The message hash. A message that the chain refuses throws.
   */
  async send(boc: string): Promise<string> {
    const message = loadMessage(Cell.fromBase64(boc).beginParse());
    this.record(await this.blockchain.sendMessage(message));

    return messageHash(message);
  }

  /** The recorded transactions of an account, in the order of their lt. */
  transactionsOf(address: string): readonly TraceTransaction[] {
    return this.byAccount.get(Address.parse(address).toRawString()) ?? [];
  }

  /** The transactions of the trace that holds the message with this hash, or `null` for an unknown hash. */
  trace(hash: string): readonly TraceTransaction[] | null {
    return this.traceOf.get(hash) ?? null;
  }

  private record(result: SendMessageResult): void {
    const trace = result.transactions.map(rawTransactionOf);
    trace.forEach((transaction) => {
      const list = this.byAccount.get(transaction.account) ?? [];
      list.push(transaction);
      this.byAccount.set(transaction.account, list);
      if (transaction.in_msg !== null) {
        this.traceOf.set(transaction.in_msg.hash, trace);
      }
    });
  }
}
