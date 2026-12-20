import { Address, external, internal, SendMode, beginCell, storeMessage } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import { Timeout } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { DurableObject } from 'cloudflare:workers';
import { nowMs } from './clock';
import { tonApiOf } from './ton-api';

// The global id of TON testnet in the wallet id of wallet v5r1 (-239 is mainnet).
const TESTNET_GLOBAL_ID = -3;
const SEED_BYTES = 32;
// The expiry time of a message is 60 s after the signing (architecture.md, *Wallet object*).
const EXPIRY_MS = 60_000;
// The wait between two seqno reads while a message is in flight. Provisional, not measured: about
// two testnet blocks, and one read each second stays inside the toncenter rate limit.
const SEQNO_POLL_MS = 1_000;

/** The maintainer wallet and its secret key. */
export interface MaintainerWallet {
  readonly wallet: WalletContractV5R1;
  readonly secretKey: Buffer;
}

/** A request for one Timeout: the table, the round id that the Timeout holds and the TON for its gas. */
export interface TimeoutRequest {
  readonly table: string;
  readonly roundId: bigint;
  readonly value: bigint;
}

/** A sent Timeout. The times are Unix milliseconds. */
export interface SentTimeout {
  readonly hash: string;
  readonly seqno: number;
  readonly sentAt: number;
  readonly expiresAt: number;
}

/** The Timeout values of the maintainer wallet for all tables. */
export interface WalletStats {
  readonly timeoutCount: number;
  readonly lastTimeout: { readonly table: string; readonly roundId: bigint; readonly sentAt: number } | null;
}

interface StateRow extends Record<string, SqlStorageValue> {
  pending_seqno: number | null;
  pending_expires_at: number | null;
  timeout_count: number;
  last_table: string | null;
  last_round_id: string | null;
  last_sent_at: number | null;
}

/**
 * Builds the maintainer wallet v5r1 of TON testnet from the secret key (architecture.md, *Maintainer key*).
 *
 * @param secretKeyHex - The ed25519 secret key as hex. Its first 32 bytes are the seed.
 * @returns The wallet and the full secret key that the seed gives.
 */
export const maintainerWalletOf = (secretKeyHex: string): MaintainerWallet => {
  const { publicKey, secretKey } = keyPairFromSeed(Buffer.from(secretKeyHex, 'hex').subarray(0, SEED_BYTES));
  const wallet = WalletContractV5R1.create({
    publicKey,
    walletId: { networkGlobalId: TESTNET_GLOBAL_ID, context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 } }
  });

  return { wallet, secretKey };
};

/**
 * The wallet object of the maintainer wallet (architecture.md, *Wallet object*). It sends each message
 * of the maintainer wallet, one at a time, so two tables never use the same seqno.
 */
export class WalletObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS wallet_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        pending_seqno INTEGER,
        pending_expires_at INTEGER,
        timeout_count INTEGER NOT NULL,
        last_table TEXT,
        last_round_id TEXT,
        last_sent_at INTEGER
      );
      INSERT OR IGNORE INTO wallet_state (id, timeout_count) VALUES (1, 0);
    `);
  }

  /**
   * Signs and sends one Timeout from the maintainer wallet. It sends only after the message before it
   * reached the chain (the chain seqno increased) or expired.
   *
   * @param request - `table`: the table address. `roundId`: the round id of the Timeout. `value`: the TON for the gas.
   * @returns The message hash, the seqno, the send time and the expiry time.
   */
  async sendTimeout({ table, roundId, value }: TimeoutRequest): Promise<SentTimeout> {
    const api = tonApiOf(this.env);
    const { wallet, secretKey } = maintainerWalletOf(this.env.MAINTAINER_SECRET_KEY);
    const seqno = await this.nextSeqno(() => api.getWalletSeqno(wallet.address.toRawString()));
    // From the check of the message in flight in `nextSeqno` to the write of the new one, the code has
    // no await. So no other request runs between them, and two requests never sign the same seqno.
    const sentAt = nowMs();
    const expiresAt = sentAt + EXPIRY_MS;
    const transfer = wallet.createTransfer({
      seqno,
      secretKey,
      timeout: Math.floor(expiresAt / 1000),
      sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
      messages: [internal({ to: Address.parse(table), value, bounce: true, body: Timeout.toCell(Timeout.create({ roundId })) })]
    });
    const boc = beginCell()
      .store(storeMessage(external({ to: wallet.address, body: transfer })))
      .endCell()
      .toBoc()
      .toString('base64');
    // The message in flight goes to the storage before the send. So a restart never signs a second
    // message with this seqno before this one expires.
    this.ctx.storage.sql.exec('UPDATE wallet_state SET pending_seqno = ?, pending_expires_at = ? WHERE id = 1', seqno, expiresAt);
    const hash = await api.sendBoc(boc);
    this.ctx.storage.sql.exec(
      'UPDATE wallet_state SET timeout_count = timeout_count + 1, last_table = ?, last_round_id = ?, last_sent_at = ? WHERE id = 1',
      table,
      roundId.toString(),
      sentAt
    );

    return { hash, seqno, sentAt, expiresAt };
  }

  /** Reads the Timeout count and the last Timeout from the storage, with no request to the chain. */
  async stats(): Promise<WalletStats> {
    const { timeout_count: timeoutCount, last_table: table, last_round_id: roundId, last_sent_at: sentAt } = this.state();

    return {
      timeoutCount,
      lastTimeout: table === null || roundId === null || sentAt === null ? null : { table, roundId: BigInt(roundId), sentAt }
    };
  }

  private state(): StateRow {
    return this.ctx.storage.sql.exec<StateRow>('SELECT * FROM wallet_state WHERE id = 1').one();
  }

  // Reads the chain seqno until the message in flight reached the chain or expired. Returns that seqno.
  // The expiry time ends the wait.
  private async nextSeqno(read: () => Promise<number>): Promise<number> {
    for (;;) {
      const seqno = await read();
      const { pending_seqno: pendingSeqno, pending_expires_at: pendingExpiresAt } = this.state();
      if (pendingSeqno === null || pendingExpiresAt === null || seqno > pendingSeqno || nowMs() >= pendingExpiresAt) {
        return seqno;
      }

      await scheduler.wait(SEQNO_POLL_MS);
    }
  }
}
