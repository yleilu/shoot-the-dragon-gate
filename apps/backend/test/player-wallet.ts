import { beginCell, external, internal, SendMode, storeMessage, storeOutList } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { WalletContractV4, WalletContractV5R1 } from '@ton/ton';
import type { Address, Cell, OutAction, StateInit } from '@ton/core';
import type { FakeTonApi } from './fake-ton-api';

/** A test wallet with its key. Each test key is fixed and holds no real funds. */
export interface TestWallet {
  readonly address: Address;
  readonly init: StateInit;
  /** Signs the transfer body of the wallet for the messages. */
  readonly transfer: (messages: readonly { readonly to: Address; readonly body: Cell }[]) => Cell;
}

const SEED_BYTES = 32;
const SEQNO = 0;
const MESSAGE_VALUE = 50_000_000n;
// The signed expiry time of a test message, in Unix seconds: 2100-01-01 00:01 UTC, after the fake clock start.
const VALID_UNTIL_S = 4_102_444_860;

const internalsOf = (messages: readonly { readonly to: Address; readonly body: Cell }[]) =>
  messages.map(({ to, body }) => internal({ to, value: MESSAGE_VALUE, bounce: true, body }));

/**
 * A test player wallet v5r1 with a fixed key.
 *
 * @param seedByte - The byte of the 32 seed bytes. Each value gives a different wallet.
 */
export const v5r1WalletOf = (seedByte: number): TestWallet => {
  const { publicKey, secretKey } = keyPairFromSeed(Buffer.alloc(SEED_BYTES, seedByte));
  const wallet = WalletContractV5R1.create({ workchain: 0, publicKey });

  return {
    address: wallet.address,
    init: wallet.init,
    transfer: (messages) =>
      wallet.createTransfer({
        seqno: SEQNO,
        secretKey,
        timeout: VALID_UNTIL_S,
        sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
        messages: internalsOf(messages)
      })
  };
};

/**
 * A test wallet v4 with a fixed key: a wallet with a code that is not the code of wallet v5r1.
 *
 * @param seedByte - The byte of the 32 seed bytes.
 */
export const v4WalletOf = (seedByte: number): TestWallet => {
  const { publicKey, secretKey } = keyPairFromSeed(Buffer.alloc(SEED_BYTES, seedByte));
  const wallet = WalletContractV4.create({ workchain: 0, publicKey });

  return {
    address: wallet.address,
    init: wallet.init,
    transfer: (messages) => wallet.createTransfer({ seqno: SEQNO, secretKey, timeout: VALID_UNTIL_S, messages: internalsOf(messages) })
  };
};

/**
 * Builds the signed external message of a test wallet as a base64 BOC.
 *
 * @param wallet - The test wallet.
 * @param messages - The internal messages.
 * @param options - `to`: the destination, by default the wallet address. `init`: the state init, by default none.
 */
export const signedBocOf = (
  wallet: TestWallet,
  messages: readonly { readonly to: Address; readonly body: Cell }[],
  { to = wallet.address, init }: { readonly to?: Address; readonly init?: StateInit } = {}
): string =>
  beginCell()
    .store(storeMessage(external({ to, init, body: wallet.transfer(messages) })))
    .endCell()
    .toBoc()
    .toString('base64');

/**
 * Gives the test wallet an active account with the code and the data of a state init.
 *
 * @param fake - The fake TON API.
 * @param address - The account address.
 * @param init - The state init whose code and data the account holds.
 */
export const setActiveWallet = (fake: FakeTonApi, address: Address, init: StateInit): void => {
  fake.accounts.set(address.toRawString(), {
    status: 'active',
    balance: 1_000_000_000n,
    code: init.code === null || init.code === undefined ? null : init.code.toBoc().toString('base64'),
    data: init.data === null || init.data === undefined ? null : init.data.toBoc().toString('base64')
  });
};

// The opcode of a signed external request of wallet v5r1 ("sign").
const SIGNED_EXTERNAL = 0x7369676e;
const SIGNATURE_BITS = 512;
// The op of the extended action add_extension of wallet v5r1.
const ADD_EXTENSION = 2;

/**
 * Builds an external message of wallet v5r1 with any out list, with a zero signature. The relay checks
 * no signature, so the message tests only the checks of the relay.
 *
 * @param wallet - The test wallet v5r1.
 * @param options - `actions`: the out list, or null for none. `extendedTo`: an address for an add_extension action.
 */
export const v5r1RequestBocOf = (
  wallet: TestWallet,
  { actions, extendedTo }: { readonly actions: OutAction[] | null; readonly extendedTo?: Address }
): string => {
  const body = beginCell()
    .storeUint(SIGNED_EXTERNAL, 32)
    .storeUint(0, 32)
    .storeUint(VALID_UNTIL_S, 32)
    .storeUint(SEQNO, 32)
    .storeMaybeRef(actions === null ? null : beginCell().store(storeOutList(actions)).endCell());
  if (extendedTo === undefined) {
    body.storeBit(false);
  } else {
    body.storeBit(true).storeRef(beginCell().storeUint(ADD_EXTENSION, 8).storeAddress(extendedTo).endCell());
  }

  return beginCell()
    .store(storeMessage(external({ to: wallet.address, body: body.storeUint(0, SIGNATURE_BITS).endCell() })))
    .endCell()
    .toBoc()
    .toString('base64');
};

/** A send action of an internal message, for `v5r1RequestBocOf`. */
export const sendAction = ({ to, body }: { readonly to: Address; readonly body: Cell }): OutAction => ({
  type: 'sendMsg',
  mode: SendMode.PAY_GAS_SEPARATELY,
  outMsg: internal({ to, value: MESSAGE_VALUE, bounce: true, body })
});
