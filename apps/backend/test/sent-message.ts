import { Cell, loadMessage, loadOutList } from '@ton/core';
import { Timeout } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import type { FakeTonApi } from './fake-ton-api';

/** The signed fields of one Timeout from the maintainer wallet. */
export interface SentMessage {
  readonly seqno: number;
  /** The `valid_until` field of the signed message, in Unix seconds. */
  readonly validUntil: number;
  readonly to: string;
  readonly value: bigint;
  readonly roundId: bigint;
}

/**
 * Reads the signed fields of a v5r1 external message and its one internal message, a Timeout.
 *
 * @param boc - The external message as a base64 BOC.
 * @returns The seqno, the expiry time, the target, the TON and the round id.
 */
export const sentMessageOf = (boc: string): SentMessage => {
  const body = loadMessage(Cell.fromBase64(boc).beginParse()).body.beginParse();
  body.skip(64);
  const validUntil = body.loadUint(32);
  const seqno = body.loadUint(32);
  body.loadBit();
  const [action] = loadOutList(body.loadRef().beginParse());
  if (action === undefined || action.type !== 'sendMsg' || action.outMsg.info.type !== 'internal') {
    throw new Error('Expected one internal message');
  }

  const { dest, value } = action.outMsg.info;

  return {
    seqno,
    validUntil,
    to: dest.toRawString(),
    value: value.coins,
    roundId: Timeout.fromSlice(action.outMsg.body.beginParse()).roundId
  };
};

/** The signed fields of each BOC that the fake TON API received, in the order of the sends. */
export const sentMessages = (fake: FakeTonApi): SentMessage[] => fake.sentBocs.map(sentMessageOf);
