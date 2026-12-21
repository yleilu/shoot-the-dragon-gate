import { beginCell, external, internal, SendMode, storeMessage } from '@ton/core';
import type { Address, Cell } from '@ton/core';
import type { TestWallet } from './keys';

/**
 * The time from the signing of a player message to its expiry (`demo.md` *Chain connection*). The
 * relay of the backend searches for a relayed message for the same time.
 */
export const WALLET_EXPIRY_MS = 60_000;

const MS_PER_SECOND = 1_000;

/** The seqno and the expiry time (Unix ms) of the last message that a player wallet sent. */
export interface SentMessage {
  readonly seqno: number;
  readonly expiresAt: number;
}

/**
 * The seqno of the next message of a player wallet (`demo.md` *Chain connection*): the seqno of the
 * last console message. After a send, until the expiry time of the sent message passes, the larger
 * of that seqno and the seqno of the sent message plus 1.
 *
 * @param consoleSeqno - The seqno of the wallet from the last console message.
 * @param sent - The last sent message of the wallet, or `null`.
 * @param nowMs - The time of the signing, in Unix ms.
 */
export const nextSeqno = (consoleSeqno: number, sent: SentMessage | null, nowMs: number): number =>
  sent === null || nowMs > sent.expiresAt ? consoleSeqno : Math.max(consoleSeqno, sent.seqno + 1);

/** One internal message of a player wallet to a contract of the game. */
export interface PlayerMessage {
  readonly to: Address;
  readonly value: bigint;
  readonly body: Cell;
}

export interface SignOptions {
  readonly wallet: TestWallet;
  readonly seqno: number;
  /** The time of the signing, in Unix ms. */
  readonly nowMs: number;
  readonly message: PlayerMessage;
}

/**
 * Signs one player message with the key of its wallet v5r1 (`demo.md` *Chain connection*). The
 * signed request expires 60 s after the signing. A message with seqno 0 is the first message of the
 * wallet, so it carries the state init of wallet v5r1: the account is not active yet.
 *
 * @param options - The wallet, the seqno, the time of the signing and the internal message.
 * @returns The external message to the wallet, as a cell for the BOC of the relay.
 */
export const signPlayerMessage = ({ wallet, seqno, nowMs, message }: SignOptions): Cell => {
  const { contract, secretKey } = wallet;
  const { to, value, body } = message;
  const signed = contract.createTransfer({
    seqno,
    secretKey,
    timeout: Math.floor(nowMs / MS_PER_SECOND) + WALLET_EXPIRY_MS / MS_PER_SECOND,
    sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
    messages: [internal({ to, value, body, bounce: true })],
  });

  return beginCell()
    .store(storeMessage(external({ to: contract.address, init: seqno === 0 ? contract.init : undefined, body: signed })))
    .endCell();
};
