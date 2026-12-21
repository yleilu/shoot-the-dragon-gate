import { describe, expect, test } from 'bun:test';
import { Address, Cell, contractAddress } from '@ton/core';
import { signVerify } from '@ton/crypto';
import { createTestKeys } from './keys';
import type { TestWallet } from './keys';
import { nextSeqno, signPlayerMessage } from './signer';
import { START_MS, internalOf, memoryStorage, readSigned } from './test-support';

const TABLE = Address.parse(`0:${'a'.repeat(64)}`);

const firstWallet = (): TestWallet => {
  const [wallet] = createTestKeys(memoryStorage()).wallets;
  if (wallet === undefined) {
    throw new Error('The keys hold no wallet');
  }

  return wallet;
};

const sign = (wallet: TestWallet, seqno: number, deploy = false): Cell =>
  signPlayerMessage({ wallet, seqno, deploy, nowMs: START_MS, message: { to: TABLE, value: 50_000_000n, body: Cell.EMPTY } });

describe('testnet signer', () => {
  test('demo#3 after a send with seqno 7 the next message uses seqno 8 until the expiry, then the console seqno', () => {
    const sent = { seqno: 7, expiresAt: START_MS + 60_000 };

    expect(nextSeqno(7, null, START_MS)).toBe(7);
    expect(nextSeqno(7, sent, START_MS + 1_000)).toBe(8);
    expect(nextSeqno(7, sent, START_MS + 60_000)).toBe(8);
    expect(nextSeqno(9, sent, START_MS + 1_000)).toBe(9);
    expect(nextSeqno(7, sent, START_MS + 60_001)).toBe(7);
  });

  test('demo#3 a signed message holds the seqno, an expiry 60 s after the signing, the target and a valid signature of the wallet key', () => {
    const wallet = firstWallet();

    const signed = readSigned(sign(wallet, 7));

    expect(signed.message.info.type === 'external-in' && signed.message.info.dest.equals(wallet.address)).toBe(true);
    expect(signed.seqno).toBe(7);
    expect(signed.validUntil).toBe(START_MS / 1000 + 60);
    expect(signed.validUntil - START_MS / 1000).toBeLessThanOrEqual(60);
    expect(internalOf(sign(wallet, 7)).to).toBe(TABLE.toRawString());
    expect(signVerify(signed.signedPart.hash(), signed.signature, wallet.contract.publicKey)).toBe(true);
  });

  test('demo#3 a message of a wallet that is not active carries the v5r1 state init at each seqno, and a message of an active wallet carries none', () => {
    const wallet = firstWallet();

    const { init } = readSigned(sign(wallet, 1, true)).message;
    const later = readSigned(sign(wallet, 1, false)).message.init;

    expect(init === null || init === undefined ? null : contractAddress(0, init).toRawString()).toBe(wallet.address.toRawString());
    expect(init === null || init === undefined || init.code === null || init.code === undefined ? null : init.code.hash().toString('hex')).toBe(
      wallet.contract.init.code.hash().toString('hex'),
    );
    expect(later === null || later === undefined).toBe(true);
  });
});
