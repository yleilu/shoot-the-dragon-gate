import { EXPIRY_GRACE_MS } from './signer';
import type { PlayerResult } from '../types';
import type { TableChannelState, TestnetState } from './snapshot';

const MS_PER_SECOND = 1_000;

/** A message that the relay accepted, while the console waits for its result on the chain. */
interface Waiting {
  readonly table: string;
  readonly hash: string;
  readonly expiresAt: number;
  readonly resolve: (result: PlayerResult) => void;
}

/**
 * The result of an accepted message from the state of its table channel (`demo.md` *Reactions*,
 * **Results of an accepted message in testnet mode**): "ok" for an event with its relay hash, the
 * refusal of a refused transaction with that hash, `R3 MessageExpired` 10 s after its expiry time, or
 * `null` while none of the three holds.
 *
 * @param channel - The table channel of the action, or `undefined` before its first message.
 * @param waiting - The relay hash and the expiry time (Unix ms) of the message.
 * @param nowMs - The browser clock, in Unix ms.
 */
export const outcomeOf = (
  channel: TableChannelState | undefined,
  { hash, expiresAt }: Pick<Waiting, 'hash' | 'expiresAt'>,
  nowMs: number,
): PlayerResult | null => {
  if (channel !== undefined && channel.events.some((event) => event.hash === hash)) {
    return { ok: true, hash };
  }
  const refusal = channel === undefined ? undefined : channel.refusals.get(hash);
  if (refusal !== undefined) {
    return refusal;
  }

  return nowMs >= expiresAt + EXPIRY_GRACE_MS ? { ok: false, code: 'R3', name: 'MessageExpired', expiry: expiresAt / MS_PER_SECOND } : null;
};

export interface Outcomes {
  /** Records the expiry time (Unix ms) of a message that the relay accepted, by its relay hash. */
  readonly accepted: (hash: string, expiresAt: number) => void;
  /** Gives the final result of a result of an action on `table`. */
  readonly settle: (table: string, result: PlayerResult, state: TestnetState, nowMs: number) => Promise<PlayerResult>;
  /** Settles each waiting message whose result the state holds, or whose expiry time passed 10 s ago. */
  readonly check: (state: TestnetState, nowMs: number) => void;
}

/** Creates the waits of the accepted messages of the console. */
export const createOutcomes = (): Outcomes => {
  const expiries = new Map<string, number>();
  let waiting: readonly Waiting[] = [];

  const check = (state: TestnetState, nowMs: number): void => {
    waiting = waiting.filter((entry) => {
      const outcome = outcomeOf(state.tables.get(entry.table), entry, nowMs);
      if (outcome === null) {
        return true;
      }
      // The wait of a message ends one time, so the connection keeps no expiry of it after the end.
      expiries.delete(entry.hash);
      entry.resolve(outcome);

      return false;
    });
  };

  return {
    accepted: (hash, expiresAt) => {
      expiries.set(hash, expiresAt);
    },
    settle: (table, result, state, nowMs) => {
      const expiresAt = result.ok && result.hash !== undefined ? expiries.get(result.hash) : undefined;
      if (!result.ok || result.hash === undefined || expiresAt === undefined) {
        return Promise.resolve(result);
      }
      const { hash } = result;

      return new Promise((resolve) => {
        waiting = [...waiting, { table, hash, expiresAt, resolve }];
        check(state, nowMs);
      });
    },
    check,
  };
};
