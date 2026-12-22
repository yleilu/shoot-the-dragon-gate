import { minTon, timeoutReserve } from '@stdg/contracts-ts';
import type { LastTimeout } from '../types';
import type { FillerGuard } from './next-cards';
import type { SimulatedWorld } from './start';
import type { TableRegistry } from './tables';

export interface MaintainerContext {
  readonly world: SimulatedWorld;
  readonly tables: TableRegistry;
  /** Drops the filler before each Timeout (`demo.md` *Next cards control*). */
  readonly fillerGuard: FillerGuard;
  /**
   * Runs in the job of the check after the send of a Timeout. With a block interval of 0, it waits for
   * the result, so the read after the check holds it. With blocks, it waits for nothing.
   */
  readonly settleInJob: (settled: Promise<unknown>) => Promise<void>;
}

/** The simulated maintainer (`demo.md` *Simulated maintainer*). The page cannot reach it. */
export interface Maintainer {
  /** Reads the upkeep state of each table and sends each Timeout that is due. Runs inside a serial job. */
  readonly check: () => Promise<void>;
  readonly timeoutsSent: () => number;
  /** The last Timeout of a table, or `null` before its first Timeout. */
  readonly lastTimeout: (table: string) => LastTimeout | null;
}

/**
 * Creates the simulated maintainer. It is the only sender from the maintainer wallet, and this file
 * is the only file that builds a Timeout (demo.md *Simulated maintainer*). The Timeout goes on the
 * list of the next block. Until its result, the last Timeout is `sent`, and the maintainer sends no
 * second Timeout for the same table and round. A failed Timeout leaves the last Timeout unchanged,
 * and the next check sends it again.
 *
 * @param context - The world with the maintainer wallet, the table registry, the filler guard and the step after a send.
 */
export const createMaintainer = (context: MaintainerContext): Maintainer => {
  const { world, tables, fillerGuard, settleInJob } = context;
  const { blockchain, maintainer } = world;
  const lastTimeouts = new Map<string, LastTimeout>();
  // The table and the round id of each Timeout that waits for its result.
  const inFlight = new Set<string>();
  let sent = 0;

  const balance = async (): Promise<bigint> => (await blockchain.getContract(maintainer.address)).balance;

  const checkTable = async (table: string): Promise<void> => {
    const contract = tables.contract(table);
    const { roundId, playerOnTurn, turnDeadline } = await contract.getUpkeepState();
    if (playerOnTurn === null || BigInt(blockchain.now ?? 0) < turnDeadline) {
      return;
    }
    const key = `${table} ${roundId}`;
    if (inFlight.has(key) || (await balance()) < timeoutReserve(world.feePrices())) {
      return;
    }
    const previous = lastTimeouts.get(table);
    lastTimeouts.set(table, { roundId, state: 'sent' });
    inFlight.add(key);
    sent += 1;
    let ended = false;
    // Runs in the last block of the trace, so the snapshot of the finality block holds the last Timeout.
    const end = (confirmed: boolean): void => {
      if (ended) {
        return;
      }
      ended = true;
      inFlight.delete(key);
      if (confirmed) {
        lastTimeouts.set(table, { roundId, state: 'confirmed' });
      } else if (previous === undefined) {
        lastTimeouts.delete(table);
      } else {
        lastTimeouts.set(table, previous);
      }
    };
    const { settled, finished } = await fillerGuard(table, null, () =>
      tables.enqueue({
        table,
        from: 'maintainer',
        to: contract.address,
        op: 'Timeout',
        roundId,
        send: () => contract.sendTimeout(maintainer.getSender(), minTon('Timeout', world.feePrices()), { roundId }),
        onEnded: ({ outcome }) => end(outcome.ok),
      }),
    );
    // `finished` rejects only with the error of `settled`, and `settleInJob` reports that error.
    finished.catch(() => undefined);
    await settleInJob(
      settled.catch((error: unknown) => {
        end(false);
        throw error;
      }),
    );
  };

  return {
    check: () =>
      tables
        .views()
        .reduce(async (previous, { address }) => {
          await previous;
          await checkTable(address);
        }, Promise.resolve()),
    timeoutsSent: () => sent,
    lastTimeout: (table) => lastTimeouts.get(table) ?? null,
  };
};
