import { Address, Cell } from '@ton/core';
import { OpenTable, TableDeployBounced, TableOpened, TableOpenRefused } from '@stdg/contracts-ts/src/gen/GameLobby.gen';
import type { TonTransaction } from './ton-api';

// The parts of a GameLobby transaction that the console object keeps (architecture.md, *Console object*).

/** One fact of a GameLobby transaction. Each address is raw. Each time is in Unix milliseconds. */
export type LobbyEvent =
  | { readonly kind: 'opened'; readonly queryId: bigint; readonly opener: string | null; readonly table: string }
  | { readonly kind: 'refused'; readonly queryId: bigint; readonly opener: string; readonly exitCode: number }
  | {
      readonly kind: 'bounced';
      readonly queryId: bigint;
      readonly opener: string;
      /** The table whose deploy message bounced: the sender of the bounce. */
      readonly table: string;
      /** The hash of the bounced message. Its trace holds the failed transaction of the table. */
      readonly bounceHash: string;
    }
  | { readonly kind: 'accepted'; readonly queryId: bigint; readonly opener: string; readonly openedAt: number };

const cellOf = (body: string | null): Cell | null => {
  if (body === null) {
    return null;
  }

  try {
    return Cell.fromBase64(body);
  } catch {
    return null;
  }
};

// The 32-bit opcode of a message body, or null when the body has fewer bits.
const prefixOf = (cell: Cell): number | null => {
  const slice = cell.beginParse();

  return slice.remainingBits < 32 ? null : slice.preloadUint(32);
};

const rawOf = (address: string): string => Address.parse(address).toRawString();

// A body with the right opcode and wrong fields gives nothing, so it cannot stop the fold.
const parsed = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

const openedOf = (body: string): LobbyEvent | null => {
  const cell = cellOf(body);
  if (cell === null || prefixOf(cell) !== TableOpened.PREFIX) {
    return null;
  }

  const event = parsed(() => TableOpened.fromSlice(cell.beginParse()));

  return event === null
    ? null
    : { kind: 'opened', queryId: event.queryId, opener: event.opener === null ? null : event.opener.toRawString(), table: event.table.toRawString() };
};

const replyOf = (
  { destination, body }: TonTransaction['outMessages'][number],
  transaction: TonTransaction
): LobbyEvent | null => {
  const cell = cellOf(body);
  const prefix = cell === null ? null : prefixOf(cell);
  if (cell === null || prefix === null) {
    return null;
  }
  if (prefix === TableOpenRefused.PREFIX) {
    const refusal = parsed(() => TableOpenRefused.fromSlice(cell.beginParse()));

    return refusal === null ? null : { kind: 'refused', queryId: refusal.queryId, opener: rawOf(destination), exitCode: Number(refusal.exitCode) };
  }

  const { inMessageSource: table, inMessageHash: bounceHash } = transaction;
  if (prefix !== TableDeployBounced.PREFIX || table === null || bounceHash === null) {
    return null;
  }

  const bounce = parsed(() => TableDeployBounced.fromSlice(cell.beginParse()));

  return bounce === null ? null : { kind: 'bounced', queryId: bounce.queryId, opener: rawOf(destination), table: rawOf(table), bounceHash };
};

// An open message that passed all checks of the lobby: the transaction did not fail and sent no
// TableOpenRefused. The console object needs only the opcode and the queryId of the body.
const acceptedOf = (transaction: TonTransaction, replies: readonly LobbyEvent[]): LobbyEvent | null => {
  const cell = cellOf(transaction.inMessageBody);
  const { inMessageSource: opener } = transaction;
  if (cell === null || opener === null || transaction.exitCode !== null || replies.some(({ kind }) => kind === 'refused')) {
    return null;
  }

  const slice = cell.beginParse();
  if (slice.remainingBits < 96 || slice.loadUint(32) !== OpenTable.PREFIX) {
    return null;
  }

  return { kind: 'accepted', queryId: slice.loadUintBig(64), opener: rawOf(opener), openedAt: transaction.nowMs };
};

/**
 * The facts of one GameLobby transaction that the console object keeps: each event `TableOpened`, each
 * `TableOpenRefused` and `TableDeployBounced` message, and an open message that passed all checks.
 *
 * @param transaction - A transaction of GameLobby.
 * @returns The facts, in the order of the transaction. A body that is no such message gives nothing.
 */
export const lobbyEventsOf = (transaction: TonTransaction): LobbyEvent[] => {
  const replies = transaction.outMessages.map((message) => replyOf(message, transaction)).filter((event) => event !== null);
  const accepted = acceptedOf(transaction, replies);

  return [
    ...(accepted === null ? [] : [accepted]),
    ...replies,
    ...transaction.events.map(openedOf).filter((event) => event !== null)
  ];
};
