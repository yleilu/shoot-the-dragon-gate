import { beginCell, external, internal, SendMode, storeMessage } from '@ton/core';
import type { Cell } from '@ton/core';
import type { WalletContractV5R1 } from '@ton/ton';

import type { Part } from './testnet-sweep-plan';

/** The time from the signing of a transfer to its expiry, in seconds. */
export const TRANSFER_EXPIRY_S = 60;

const MS_PER_SECOND = 1_000;

export interface TransferOptions {
  readonly wallet: WalletContractV5R1;
  readonly secretKey: Buffer;
  readonly seqno: number;
  /** The time of the signing, in Unix ms. */
  readonly nowMs: number;
  readonly parts: readonly Part[];
}

/**
 * Signs one v5r1 transfer of an old wallet. Each part is one non-bounceable internal message with send
 * mode 3 (pay the fees apart, ignore errors). The transfer expires 60 s after the signing.
 *
 * @param options - The wallet, its secret key, its seqno, the time of the signing and the parts.
 * @returns The external message to the wallet, for `POST /message`.
 */
export const buildTransfer = ({ wallet, secretKey, seqno, nowMs, parts }: TransferOptions): Cell => {
  const body = wallet.createTransfer({
    seqno,
    secretKey,
    timeout: Math.floor(nowMs / MS_PER_SECOND) + TRANSFER_EXPIRY_S,
    sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
    messages: parts.map(({ address, amount }) => internal({ to: address, value: amount, bounce: false })),
  });

  return beginCell().store(storeMessage(external({ to: wallet.address, body }))).endCell();
};
