import { describe, expect, test } from 'bun:test';
import { Address, beginCell, Cell, loadMessage, loadOutList, toNano } from '@ton/core';
import type { MessageRelaxed } from '@ton/core';
import { keyPairFromSeed, signVerify } from '@ton/crypto';
import { Blockchain } from '@ton/sandbox';

import { oldWallet } from './testnet-sweep-keys';
import { transferFee } from './testnet-sweep-plan';
import { buildTransfer, TRANSFER_EXPIRY_S } from './testnet-sweep-transfer';

const SIGNATURE_BITS = 512;
const NOW_MS = 1_800_000_000_000;
const NOW_S = NOW_MS / 1_000;
const { publicKey, secretKey } = keyPairFromSeed(Buffer.alloc(32, 7));
const wallet = oldWallet(publicKey);
const addressOf = (n: number): Address => new Address(0, Buffer.alloc(32, n));
const PARTS = [
  { address: addressOf(1), amount: toNano('1') },
  { address: addressOf(2), amount: toNano('0.5') },
];

// Reads a signed v5r1 request back, the same way as readSigned of the web testnet test support.
const readSigned = (boc: Cell) => {
  const message = loadMessage(boc.beginParse());
  const body = message.body.beginParse();
  const bits = body.loadBits(body.remainingBits - SIGNATURE_BITS);
  const refs = Array.from({ length: body.remainingRefs }, () => body.loadRef());
  const signedPart = refs.reduce((builder, ref) => builder.storeRef(ref), beginCell().storeBits(bits)).endCell();
  const signature = body.loadBuffer(SIGNATURE_BITS / 8);
  const header = signedPart.beginParse();
  header.skip(32);
  const walletId = header.loadInt(32);
  const validUntil = header.loadUint(32);
  const seqno = header.loadUint(32);
  const actions = header.loadMaybeRef();
  const sends = actions === null ? [] : loadOutList(actions.beginParse()).flatMap((action) => (action.type === 'sendMsg' ? [action] : []));

  return { message, walletId, validUntil, seqno, signedPart, signature, sends };
};

const destinationOf = (internal: MessageRelaxed): { readonly to: string; readonly value: bigint; readonly bounce: boolean } => {
  if (internal.info.type !== 'internal') {
    throw new Error('The action holds no internal message');
  }

  return { to: internal.info.dest.toRawString(), value: internal.info.value.coins, bounce: internal.info.bounce };
};

describe('testnet sweep transfer', () => {
  test('buildTransfer signs the seqno with the old wallet key, expires in 60 s and goes to the old wallet', () => {
    const signed = readSigned(buildTransfer({ wallet, secretKey, seqno: 41, nowMs: NOW_MS, parts: PARTS }));

    expect(signed.seqno).toBe(41);
    expect(signed.validUntil > NOW_S).toBe(true);
    expect(signed.validUntil - NOW_S <= 60).toBe(true);
    expect(TRANSFER_EXPIRY_S).toBe(60);
    expect(signVerify(signed.signedPart.hash(), signed.signature, publicKey)).toBe(true);
    // The data of wallet v5r1: the signature flag (1 bit), the seqno (32 bits), then the wallet id.
    const data = wallet.init.data.beginParse();
    data.skip(1 + 32);
    expect(signed.walletId).toBe(data.loadInt(32));
    expect(signed.message.info.dest?.toString()).toBe(wallet.address.toString());
  });

  test('buildTransfer sends each part with send mode 3, non-bounceable, to its destination', () => {
    const { sends } = readSigned(buildTransfer({ wallet, secretKey, seqno: 1, nowMs: NOW_MS, parts: PARTS }));

    expect(sends.map(({ mode }) => Number(mode))).toEqual([3, 3]);
    expect(sends.map(({ outMsg }) => destinationOf(outMsg))).toEqual(
      PARTS.map(({ address, amount }) => ({ to: address.toRawString(), value: amount, bounce: false })),
    );
  });

  test('one built transfer from a funded v5r1 wallet with id -239 pays each destination in the sandbox, within the fee estimate', async () => {
    const blockchain = await Blockchain.create();
    blockchain.now = NOW_S;
    const funder = await blockchain.treasury('funder');
    await funder.send({ to: wallet.address, value: toNano('5'), init: wallet.init, bounce: false });
    const opened = blockchain.openContract(wallet);
    const before = (await blockchain.getContract(wallet.address)).balance;
    const seqno = await opened.getSeqno();

    const result = await blockchain.sendMessage(buildTransfer({ wallet, secretKey, seqno, nowMs: NOW_MS, parts: PARTS }));

    for (const { address, amount } of PARTS) {
      const received = result.transactions.find((tx) => tx.inMessage?.info.dest?.toString() === address.toString());
      expect(received?.inMessage?.info.type === 'internal' ? received.inMessage.info.value.coins : 0n).toBe(amount);
    }
    const after = (await blockchain.getContract(wallet.address)).balance;
    const spent = before - after - toNano('1.5');
    expect(await opened.getSeqno()).toBe(seqno + 1);
    expect(spent > 0n).toBe(true);
    expect(spent <= transferFee(PARTS.length)).toBe(true);
  });

  test('a transfer signed with a different key fails in the sandbox and pays nothing', async () => {
    const blockchain = await Blockchain.create();
    blockchain.now = NOW_S;
    const funder = await blockchain.treasury('funder');
    await funder.send({ to: wallet.address, value: toNano('5'), init: wallet.init, bounce: false });
    const other = keyPairFromSeed(Buffer.alloc(32, 8)).secretKey;

    const send = blockchain.sendMessage(buildTransfer({ wallet, secretKey: other, seqno: 1, nowMs: NOW_MS, parts: PARTS }));

    await expect(send).rejects.toThrow();
  });
});
