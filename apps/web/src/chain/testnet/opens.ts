import { Address } from '@ton/core';
import type { OpenResultMessage } from '@stdg/backend-api';
import { errorName } from '@stdg/contracts-ts';
import { OPEN_BOUNCE_WINDOW_S } from '../simulated/open-window';
import { EXPIRY_GRACE_MS } from './signer';
import type { OpenLogEntry, OpenTableResult, PendingOpen } from '../types';

const MS_PER_SECOND = 1_000;

/** An open that the console sent, and the resolve of its log entry. */
interface Waiting {
  readonly sent: Omit<OpenLogEntry, 'result'>;
  /** The block time of the lobby transaction of the open, in Unix seconds, once the console message gives it. */
  readonly openedAt: number | null;
  /** The expiry time of the signed message of the open, in Unix seconds. */
  readonly messageExpiresAt: number;
  readonly resolve: (entry: OpenLogEntry) => void;
}

/** The opens of the console in testnet mode and their results from the console messages. */
export interface OpenTracker {
  /** Adds a sent open, with the expiry time of its message in Unix ms. Gives its log entry when its result is known. */
  readonly add: (sent: Omit<OpenLogEntry, 'result'>, messageExpiresAt: number) => Promise<OpenLogEntry>;
  /** Reads the open results of a console message. */
  readonly read: (results: readonly OpenResultMessage[]) => void;
  /**
   * Gives `C8 OpenNoReply` to each accepted open whose expiry time is before the chain time. Gives `R3 MessageExpired`
   * to each open with no lobby transaction, 10 s after the expiry time of its message on the browser clock, as for each
   * other action of a player wallet.
   */
  readonly expire: (chainSeconds: number, browserSeconds: number) => void;
  /** Each open with a result, newest first. */
  readonly openLog: () => readonly OpenLogEntry[];
  /** The last open while it waits for its result. Before its lobby transaction, `openedAt` is `null`. */
  readonly pendingOpen: () => PendingOpen | null;
}

// The result of an open result message, or `null` for an accepted open, which waits.
const resultOf = (message: OpenResultMessage): OpenTableResult | null => {
  switch (message.kind) {
    case 'accepted':
      return null;
    case 'opened':
      return { ok: true, table: Address.parse(message.table).toRawString() };
    case 'refused':
      return { ok: false, exitCode: message.exitCode, name: errorName(message.exitCode) };
    case 'bounced':
      // A bounce whose failed table transaction the indexer does not show has no exit code (`architecture.md`, *Console object*).
      return message.exitCode === null
        ? { ok: false, exitCode: null, name: 'TableDeployBounced' }
        : { ok: false, exitCode: message.exitCode, name: errorName(message.exitCode) };
  }
};

const expiryOf = (openedAt: number): number => openedAt + OPEN_BOUNCE_WINDOW_S;

/** The end time of an open: the expiry time after its lobby transaction, else 10 s after the expiry time of its message. */
const endOf = ({ openedAt, messageExpiresAt }: Waiting): number =>
  openedAt === null ? messageExpiresAt + EXPIRY_GRACE_MS / MS_PER_SECOND : expiryOf(openedAt);

/**
 * Creates the tracker of the opens of testnet mode (`demo.md` *Open a table form*). The console
 * messages give the result of each open by its query id: the time of the open while it waits, then
 * the table, the refusal of the lobby or the bounce. An open with no result settles with
 * `C8 OpenNoReply` when the chain time passes its expiry time.
 */
export const createOpenTracker = (): OpenTracker => {
  const log: OpenLogEntry[] = [];
  let waiting: Waiting[] = [];

  const settle = (done: Waiting, result: OpenTableResult): void => {
    const entry: OpenLogEntry = { ...done.sent, result };
    log.unshift(entry);
    waiting = waiting.filter((open) => open !== done);
    done.resolve(entry);
  };

  return {
    add: (sent, messageExpiresAt) =>
      new Promise((resolve) => {
        waiting.push({ sent, openedAt: null, messageExpiresAt: messageExpiresAt / MS_PER_SECOND, resolve });
      }),
    read: (results) => {
      results.forEach((message) => {
        const open = waiting.find(({ sent }) => sent.queryId.toString() === message.queryId);
        if (open === undefined) {
          return;
        }
        const result = resultOf(message);
        if (result !== null) {
          settle(open, result);
        } else if (message.kind === 'accepted' && open.openedAt === null) {
          waiting = waiting.map((candidate) =>
            candidate === open ? { ...open, openedAt: Math.floor(message.openedAt / MS_PER_SECOND) } : candidate,
          );
        }
      });
    },
    expire: (chainSeconds, browserSeconds) => {
      waiting
        .filter((open) => (open.openedAt === null ? browserSeconds >= endOf(open) : chainSeconds > endOf(open)))
        .forEach((open) => {
          settle(
            open,
            open.openedAt === null
              ? { ok: false, code: 'R3', name: 'MessageExpired', expiry: open.messageExpiresAt }
              : { ok: false, code: 'C8', name: 'OpenNoReply', expiry: endOf(open) },
          );
        });
    },
    openLog: () => [...log],
    pendingOpen: () => {
      const last = waiting.at(-1);

      return last === undefined ? null : { queryId: last.sent.queryId, openedAt: last.openedAt, expiresAt: endOf(last) };
    },
  };
};
