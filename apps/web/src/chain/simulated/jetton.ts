import { Cell } from '@ton/core';
import type { Address } from '@ton/core';
import type { SandboxContract, SendMessageResult, TreasuryContract } from '@ton/sandbox';
import { jettonMinter } from '@stdg/contracts-ts';
import type { JettonMinter } from '@stdg/contracts-ts';

/** The blockchain parts that a mint needs. `operator` is the jetton admin. */
export interface JettonContext {
  readonly operator: SandboxContract<TreasuryContract>;
  readonly minter: SandboxContract<JettonMinter>;
}

// Console design values: the TON of the mint message, and the TON that the new jetton wallet keeps.
// The excess returns to the operator.
const MINT_TON = 200_000_000n;
const WALLET_TON = 50_000_000n;

/** The operator mints `amount` DGS to the jetton wallet of `to`, with a forward TON amount of 0. */
export const mintDgs = (context: JettonContext, to: Address, amount: bigint): Promise<SendMessageResult> => {
  const { operator, minter } = context;

  return minter.sendMintNewJettons(operator.getSender(), MINT_TON, {
    queryId: 0n,
    mintRecipient: to,
    tonAmount: WALLET_TON,
    internalTransferMsg: {
      ref: jettonMinter.InternalTransferStep.create({
        queryId: 0n,
        jettonAmount: amount,
        transferInitiator: null,
        sendExcessesTo: operator.address,
        forwardTonAmount: 0n,
        forwardPayload: jettonMinter.PayloadInline.create({ value: Cell.EMPTY.beginParse() }),
      }),
    },
  });
};
