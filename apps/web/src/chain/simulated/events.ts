import type { Address, Slice, Transaction } from '@ton/core';
import { gameTable } from '@stdg/contracts-ts';

/** An event of a table (`contracts/table.md`, *Events*). */
export type TableEvent =
  | gameTable.UpkeepState
  | gameTable.SeatAdded
  | gameTable.SeatRemoved
  | gameTable.TurnSkipped
  | gameTable.RoundStarted
  | gameTable.RoundEnded
  | gameTable.BalanceChanged
  | gameTable.PotChanged
  | gameTable.PotEnded
  | gameTable.DepositAccepted
  | gameTable.StrayJettons
  | gameTable.WithdrawSent
  | gameTable.WithdrawReturned
  | gameTable.TableWalletSet;

interface EventWrapper {
  readonly PREFIX: number;
  readonly fromSlice: (slice: Slice) => TableEvent;
}

const EVENT_WRAPPERS: readonly EventWrapper[] = [
  gameTable.UpkeepState,
  gameTable.SeatAdded,
  gameTable.SeatRemoved,
  gameTable.TurnSkipped,
  gameTable.RoundStarted,
  gameTable.RoundEnded,
  gameTable.BalanceChanged,
  gameTable.PotChanged,
  gameTable.PotEnded,
  gameTable.DepositAccepted,
  gameTable.StrayJettons,
  gameTable.WithdrawSent,
  gameTable.WithdrawReturned,
  gameTable.TableWalletSet,
];

const ID_BITS = 32;

/**
 * Decodes the body of one external out message of a table with the event wrappers.
 *
 * @param body - The body of the message.
 * @returns The event, or `null` for a body that is no table event.
 */
export const decodeEvent = (body: Slice): TableEvent | null => {
  if (body.remainingBits < ID_BITS) {
    return null;
  }
  const id = body.clone().loadUint(ID_BITS);
  const wrapper = EVENT_WRAPPERS.find(({ PREFIX }) => PREFIX === id);

  return wrapper === undefined ? null : wrapper.fromSlice(body);
};

/**
 * The events of one table in a message chain: the external out messages of the table, decoded with
 * the event wrappers, in transaction order.
 *
 * @param transactions - The transactions of the message chain, in order.
 * @param table - The table address.
 */
export const decodeEvents = (transactions: readonly Transaction[], table: Address): readonly TableEvent[] =>
  transactions.flatMap((transaction) =>
    transaction.outMessages.values().flatMap((message) => {
      const { info } = message;
      if (info.type !== 'external-out' || !info.src.equals(table)) {
        return [];
      }
      const event = decodeEvent(message.body.beginParse());

      return event === null ? [] : [event];
    }),
  );
