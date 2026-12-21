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
 * is the only file that builds a Timeout (demo.md *Simulated maintainer*). A failed Timeout leaves
 * the last Timeout unchanged, and the next check sends it again.
 *
 * @param context - The world with the maintainer wallet, and the table registry.
 */
export const createMaintainer = (context: MaintainerContext): Maintainer => {
  const { world, tables, fillerGuard } = context;
  const { blockchain, maintainer } = world;
  const lastTimeouts = new Map<string, LastTimeout>();
  let sent = 0;

  const balance = async (): Promise<bigint> => (await blockchain.getContract(maintainer.address)).balance;

  const checkTable = async (table: string): Promise<void> => {
    const contract = tables.contract(table);
    const { roundId, playerOnTurn, turnDeadline } = await contract.getUpkeepState();
    if (playerOnTurn === null || BigInt(blockchain.now ?? 0) < turnDeadline) {
      return;
    }
    if ((await balance()) < timeoutReserve(world.feePrices())) {
      return;
    }
    const previous = lastTimeouts.get(table);
    lastTimeouts.set(table, { roundId, state: 'sent' });
    sent += 1;
    // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the Timeout sends at once inside the block job, also with blocks
    const result = await fillerGuard(table, null, () =>
      tables.send({
        table,
        from: 'maintainer',
        to: contract.address,
        op: 'Timeout',
        roundId,
        send: () => contract.sendTimeout(maintainer.getSender(), minTon('Timeout', world.feePrices()), { roundId }),
      }),
    );
    // WIP end: docs/specs/demo.md Blocks
    if (result.ok) {
      lastTimeouts.set(table, { roundId, state: 'confirmed' });
    } else if (previous === undefined) {
      lastTimeouts.delete(table);
    } else {
      lastTimeouts.set(table, previous);
    }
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
