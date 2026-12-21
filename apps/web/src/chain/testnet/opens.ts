import { Address } from '@ton/core';
import type { OpenResultMessage } from '@stdg/backend-api';
import { errorName } from '@stdg/contracts-ts';
import { OPEN_BOUNCE_WINDOW_S } from '../simulated/open-window';
import type { OpenLogEntry, OpenTableResult, PendingOpen } from '../types';

const MS_PER_SECOND = 1_000;

/** An open that the console sent, and the resolve of its log entry. */
interface Waiting {
  readonly sent: Omit<OpenLogEntry, 'result'>;
  /** The block time of the lobby transaction of the open, in Unix seconds, once the console message gives it. */
  readonly openedAt: number | null;
  readonly resolve: (entry: OpenLogEntry) => void;
}

/** The opens of the console in testnet mode and their results from the console messages. */
export interface OpenTracker {
  /** Adds a sent open. Gives its log entry when its result is known. */
  readonly add: (sent: Omit<OpenLogEntry, 'result'>) => Promise<OpenLogEntry>;
  /** Reads the open results of a console message. */
  readonly read: (results: readonly OpenResultMessage[]) => void;
  /** Gives `C8 OpenNoReply` to each accepted open whose expiry time is before the chain time. */
  readonly expire: (chainSeconds: number) => void;
  /** Each open with a result, newest first. */
  readonly openLog: () => readonly OpenLogEntry[];
  /** The last open while it waits for its result, after the console message gave its time. */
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
      // WIP not final: docs/specs/architecture.md Console object, tracked in M4 — a bounce whose failed table transaction is not indexed has no exit code
      return message.exitCode === null
        ? { ok: false, exitCode: null, name: 'TableDeployBounced' }
        : { ok: false, exitCode: message.exitCode, name: errorName(message.exitCode) };
    // WIP end: docs/specs/architecture.md Console object
  }
};

const expiryOf = (openedAt: number): number => openedAt + OPEN_BOUNCE_WINDOW_S;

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
    add: (sent) =>
      new Promise((resolve) => {
        waiting.push({ sent, openedAt: null, resolve });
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
    expire: (chainSeconds) => {
      waiting
        .filter(({ openedAt }) => openedAt !== null && chainSeconds > expiryOf(openedAt))
        .forEach((open) => {
          const expiry = expiryOf(open.openedAt ?? 0);
          settle(open, { ok: false, code: 'C8', name: 'OpenNoReply', expiry });
        });
    },
    openLog: () => [...log],
    pendingOpen: () => {
      const last = waiting.at(-1);
      if (last === undefined || last.openedAt === null) {
        return null;
      }

      return { queryId: last.sent.queryId, openedAt: last.openedAt, expiresAt: expiryOf(last.openedAt) };
    },
  };
};
