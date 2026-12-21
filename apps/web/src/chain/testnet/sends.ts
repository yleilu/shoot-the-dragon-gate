import { Address, Cell } from '@ton/core';
import type { ConsoleMessage, FeePricesMessage } from '@stdg/backend-api';
import { DEPOSIT_FORWARD_TON, DEPOSIT_TON, GameLobby, JettonWallet, contractCode, gameTable, jettonWallet, minTon } from '@stdg/contracts-ts';
import type { FeeMessage, FeePrices } from '@stdg/contracts-ts';
import { WALLET_FEE_RESERVE } from '../../game/wallet-fee';
import type { Clock } from '../clock';
import { tableParamsOf } from '../open-params';
import { createSerialRunner } from '../serial';
import type { Choice, ConsoleRefusal, TableParamsInput } from '../types';
import { friendlyAddress } from './keys';
import type { TestWallet } from './keys';
import type { Relay } from './relay-client';
import { expiryOf, nextSeqno, signPlayerMessage } from './signer';
import type { PlayerMessage, SentMessage } from './signer';

/** The fixed prefix length of the address of a jetton wallet: `SHARD_DEPTH` of `contracts/jetton/contracts/sharding.tolk`. */
const JETTON_SHARD_DEPTH = 8;

/**
 * The fee prices of a backend message as bigints.
 *
 * @param prices - The fee prices of a console message.
 */
export const feePricesFromMessage = ({ gas, forward }: FeePricesMessage): FeePrices => ({
  gas: { flatGasLimit: BigInt(gas.flatGasLimit), flatGasPrice: BigInt(gas.flatGasPrice), gasPrice: BigInt(gas.gasPrice) },
  forward: { lumpPrice: BigInt(forward.lumpPrice), bitPrice: BigInt(forward.bitPrice), cellPrice: BigInt(forward.cellPrice) },
});

/** One message of a player wallet, with the TON that the console adds to it. */
export interface Outgoing {
  readonly messageTon: bigint;
  readonly message: PlayerMessage;
}

/** Builds the message of an action from the wallet of the player and the fee prices of the last console message. */
export type BuildOutgoing = (wallet: TestWallet, prices: FeePrices) => Outgoing;

const toTable = (table: string, message: FeeMessage, body: Cell): BuildOutgoing => (_wallet, prices) => {
  const messageTon = minTon(message, prices);

  return { messageTon, message: { to: Address.parse(table), value: messageTon, body } };
};

const CHOICES: Readonly<Record<Choice, bigint>> = { high: gameTable.Choice.High, low: gameTable.Choice.Low };

/** The messages of the player actions to a table, with the minimum TON of each message (`contracts/table.md` *Gas and fees*). */
export const tableMessages = {
  join: (table: string): BuildOutgoing => toTable(table, 'Join', gameTable.Join.toCell(gameTable.Join.create())),
  leave: (table: string): BuildOutgoing => toTable(table, 'Leave', gameTable.Leave.toCell(gameTable.Leave.create())),
  pass: (table: string): BuildOutgoing => toTable(table, 'Pass', gameTable.Pass.toCell(gameTable.Pass.create())),
  shoot: (table: string, bet: bigint, choice: Choice | null): BuildOutgoing =>
    toTable(table, 'Shoot', gameTable.Shoot.toCell(gameTable.Shoot.create({ bet, choice: choice === null ? null : CHOICES[choice] }))),
  withdraw: (table: string, amount: bigint): BuildOutgoing =>
    toTable(table, 'Withdraw', gameTable.Withdraw.toCell(gameTable.Withdraw.create({ amount }))),
};

/**
 * The address of the jetton wallet of a player wallet, as the jetton master computes it: the state
 * init of an empty jetton wallet, in the shard of the owner.
 *
 * @param owner - The player wallet.
 * @param jettonMaster - The jetton master of DGS.
 */
export const jettonWalletOf = (owner: Address, jettonMaster: Address): Address =>
  JettonWallet.fromStorage(
    { jettonBalance: 0n, ownerAddress: owner, minterAddress: jettonMaster },
    { overrideContractCode: contractCode('JettonWallet'), toShard: { fixedPrefixLength: JETTON_SHARD_DEPTH, closeTo: owner } },
  ).address;

/**
 * The Deposit: `AskToTransfer` to the jetton wallet of the player, with the table as the recipient and
 * the player wallet for the excesses (`contracts/jetton.md` *Deposit*).
 *
 * @param table - The raw address of the table.
 * @param amount - The DGS amount.
 * @param jettonMaster - The jetton master of DGS.
 */
export const depositMessage =
  (table: string, amount: bigint, jettonMaster: Address): BuildOutgoing =>
  ({ address }) => ({
    messageTon: DEPOSIT_TON,
    message: {
      to: jettonWalletOf(address, jettonMaster),
      value: DEPOSIT_TON,
      body: JettonWallet.createCellOfAskToTransfer({
        queryId: 0n,
        jettonAmount: amount,
        transferRecipient: Address.parse(table),
        sendExcessesTo: address,
        customPayload: null,
        forwardTonAmount: DEPOSIT_FORWARD_TON,
        forwardPayload: jettonWallet.PayloadInline.create({ value: Cell.EMPTY.beginParse() }),
      }),
    },
  });

/**
 * The open: `OpenTable` to GameLobby with the open minimum (`demo.md` *Open a table form*).
 *
 * @param lobby - GameLobby.
 * @param queryId - The query id of the open.
 * @param params - The params of the form.
 */
export const openMessage =
  (lobby: Address, queryId: bigint, params: TableParamsInput): BuildOutgoing =>
  (_wallet, prices) => {
    const messageTon = minTon('OpenTable', prices);

    return { messageTon, message: { to: lobby, value: messageTon, body: GameLobby.createCellOfOpenTable({ queryId, params: tableParamsOf(params) }) } };
  };

/** The pending card actions: the keys `<table>|<roundId>` of the Shoot and the Pass of the card that wait for their end state (`demo.md` *Chain connection*, step 3). */
export interface PendingCards {
  readonly has: (table: string, roundId: bigint) => boolean;
  /** Marks the card action of the table and the round as pending. */
  readonly add: (table: string, roundId: bigint) => void;
  /** Frees the table and the round at the end state of the card action. */
  readonly remove: (table: string, roundId: bigint) => void;
}

const pendingKey = (table: string, roundId: bigint): string => `${table}|${roundId.toString()}`;

/** Creates the set of the pending card actions. */
export const createPendingCards = (): PendingCards => {
  const keys = new Set<string>();

  return {
    has: (table, roundId) => keys.has(pendingKey(table, roundId)),
    add: (table, roundId) => {
      keys.add(pendingKey(table, roundId));
    },
    remove: (table, roundId) => {
      keys.delete(pendingKey(table, roundId));
    },
  };
};

export interface WalletSenderContext {
  readonly wallets: readonly TestWallet[];
  readonly clock: Clock;
  readonly relay: Relay;
  /** The last console message, or `null` before the first one. */
  readonly lastConsole: () => ConsoleMessage | null;
}

/** A message that the relay accepted: the hash that the relay returned, and the expiry time of the message in Unix ms. */
export interface AcceptedMessage {
  readonly ok: true;
  readonly hash: string;
  readonly expiresAt: number;
}

/** Sends one message of a player wallet, or gives the console refusal `C5 WalletTonLow`. */
export type WalletSender = (player: string, build: BuildOutgoing) => Promise<AcceptedMessage | ConsoleRefusal>;

/**
 * Creates the sender of the player wallets (`demo.md` *Chain connection*). It sends one message at a
 * time. For each message, it reads the seqno, the TON balance and the fee prices from the last
 * console message. A wallet with less TON than the message plus the wallet fee reserve gets
 * `C5 WalletTonLow` and sends nothing. Else the sender signs the message with the seqno of
 * `nextSeqno` and sends it through the relay. A message that the relay accepts gives `ok`. A message
 * that the relay refuses gives `R1 RelayRefused` with the reason of the relay, and a failed request
 * gives `R2 BackendUnreachable`. A relay with no answer at its time limit (`createRelay`) gives the same
 * result, so a hung request holds the send slot for the limit only. Neither counts as sent. The `ok` result holds the hash that the relay
 * returned, which matches the message to its event or its refused transaction, and the expiry time of
 * the message (`demo.md` *Reactions*).
 *
 * @param context - The wallets, the clock, the relay and the last console message.
 */
export const createWalletSender = ({ wallets, clock, relay, lastConsole }: WalletSenderContext): WalletSender => {
  const run = createSerialRunner();
  const sent = new Map<string, SentMessage>();

  return (player, build) =>
    run(async () => {
      const wallet = wallets.find(({ name }) => name === player);
      const message = lastConsole();
      if (wallet === undefined) {
        throw new Error(`Unknown player ${player}`);
      }
      if (message === null) {
        throw new Error('The console has no console message yet, so it knows no seqno and no fee prices');
      }
      const data = message.wallets.find(({ address }) => Address.parse(address).equals(wallet.address));
      const ton = data === undefined ? 0n : BigInt(data.ton);
      const outgoing = build(wallet, feePricesFromMessage(message.feePrices));
      if (ton < outgoing.messageTon + WALLET_FEE_RESERVE) {
        return { ok: false, code: 'C5', name: 'WalletTonLow', ton, messageTon: outgoing.messageTon, address: friendlyAddress(wallet.address) };
      }
      const nowMs = clock.now();
      const consoleSeqno = data === undefined ? 0 : data.seqno;
      const seqno = nextSeqno(consoleSeqno, sent.get(player) ?? null, nowMs);
      // Console seqno 0 is the only sign that the console has of a wallet that is not active.
      const deploy = consoleSeqno === 0;
      const answer = await relay(signPlayerMessage({ wallet, seqno, deploy, nowMs, message: outgoing.message }));
      if (answer === 'unreachable') {
        return { ok: false, code: 'R2', name: 'BackendUnreachable' };
      }
      if (!answer.ok) {
        return { ok: false, code: 'R1', name: 'RelayRefused', error: answer.error };
      }
      const expiresAt = expiryOf(nowMs);
      sent.set(player, { seqno, expiresAt });

      return { ok: true, hash: answer.hash, expiresAt };
    });
};
