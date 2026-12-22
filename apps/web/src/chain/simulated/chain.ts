import type { Clock, Timer } from '../clock';
import { createSerialRunner } from '../serial';
import type { SerialRunner } from '../serial';
import type { ChainConnection, ChainSnapshot, TableView, TestControls } from '../types';
import { createPlayerActions } from './actions';
import { createBlocks } from './blocks';
import { createFaucets } from './faucet';
import { createLobby } from './lobby';
import { createMaintainer } from './maintainer';
import { createFillerGuard, createSendList, createSendNextCards, createSetNextCards } from './next-cards';
import { readSnapshot } from './snapshot';
import { startSimulated } from './start';
import type { SimulatedWorld } from './start';
import { createTableRegistry } from './tables';
import { createChainTime } from './time';

export interface SimulatedOptions {
  readonly clock: Clock;
  readonly timer: Timer;
  /** The block interval in milliseconds. The default is 0 (`demo.md` *Blocks*, Block interval rule 4). */
  readonly blockMs?: number;
  readonly maintainerTon?: bigint;
  /** The start TON of some player wallets, by player name. A test sets a smaller amount. */
  readonly playerTon?: Readonly<Partial<Record<string, bigint>>>;
  /** The version of the test table. A test sets a version that differs from the console. */
  readonly testTableVersion?: string;
  /** False leaves the test table not ready: no `InitTable` (`demo.md` *Table not ready*). The default is true. */
  readonly initTestTable?: boolean;
  /**
   * A started world. A test passes it to read the getters that a snapshot does not show. The default
   * starts a new world with `maintainerTon` and `testTableVersion`.
   */
  readonly world?: SimulatedWorld;
  /** The serial runner. A test shares it to queue a job before a tick. */
  readonly run?: SerialRunner;
  /** Gets the error of a failed tick. The default writes it to the console. */
  readonly onError?: (error: unknown) => void;
}

export interface LoggedMessage {
  readonly from: string;
  readonly to: string;
  readonly op: string;
  readonly cards: readonly number[] | null;
  readonly roundId: bigint | null;
  readonly ok: boolean;
  /** The block of the first transaction of the trace. With a block interval of 0, the current block. */
  readonly block: number;
  /** The block of the last transaction of the trace. */
  readonly lastBlock: number;
}

export interface SimulatedChain extends ChainConnection {
  readonly testControls: TestControls;
  readonly messageLog: () => readonly LoggedMessage[];
  /** The number of the current block. It starts at 0, and stays 0 with a block interval of 0. */
  readonly blockNumber: () => number;
  /** The stop of the open replies for misuse case 42 (`demo.md` *Terms*, *Test handle*). One time only. */
  readonly stopOpenReplies: () => void;
  readonly stop: () => void;
}

const TICK_MS = 1e3;

const secondsOf = (ms: number): number => Math.floor(ms / 1e3);

const TEST_TABLE_LABEL = 'Test table';

/**
 * Starts the simulated chain connection: a `@ton/sandbox` chain in the browser with the start
 * funding, the jetton, GameLobby and the test table. With a block interval of 0, a tick runs every
 * second. With a block interval above 0, a block runs at each interval (`demo.md` *Blocks*).
 *
 * @param options - The clock and the timer of the ticks, an optional maintainer start funding and an
 *   optional started world.
 */
export const createSimulatedChain = async (options: SimulatedOptions): Promise<SimulatedChain> => {
  const {
    clock,
    timer,
    blockMs = 0,
    maintainerTon,
    playerTon,
    testTableVersion,
    initTestTable,
    world: startedWorld,
    run = createSerialRunner(),
    onError = (error) => console.error(error),
  } = options;
  const world =
    startedWorld ?? (await startSimulated({ nowSeconds: secondsOf(clock.now()), maintainerTon, playerTon, testTableVersion, initTestTable }));
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  const blocks = createBlocks(world.blockchain, blockMs);
  const tables = createTableRegistry(world, blocks);
  await tables.add(world.testTable, { label: TEST_TABLE_LABEL, isTestTable: true });
  const chainTime = createChainTime(world.blockchain, clock);
  // With a block interval of 0, a send has its result in the send, so a job can wait for it. A job never waits for a block.
  const settleInJob = async (settled: Promise<unknown>): Promise<void> => {
    if (blockMs === 0) {
      await settled;
    } else {
      settled.catch(onError);
    }
  };
  const fillerGuard = createFillerGuard(createSendList(world, tables), { tables, run, afterSend: (settled) => afterSend(settled), onError });
  const maintainer = createMaintainer({ world, tables, fillerGuard, settleInJob });
  const views = (): readonly TableView[] =>
    tables.views().map((view) => ({ ...view, lastTimeout: maintainer.lastTimeout(view.address) }));
  const lobby = createLobby({ world, tables });
  const read = (): Promise<ChainSnapshot> =>
    readSnapshot(world, chainTime.offset(), views(), maintainer.timeoutsSent(), lobby.openLog(), lobby.pendingOpen());
  let current = await read();

  // Runs inside a serial job: the maintainer check, then the read of the new snapshot (demo.md, Simulated maintainer).
  const check = async (): Promise<void> => {
    lobby.expireOpens();
    await lobby.addNewTables();
    await maintainer.check();
    await tables.refresh();
    current = await read();
  };
  // Runs inside each serial job, after its transaction or its tick.
  const publish = async (): Promise<void> => {
    await check();
    listeners.forEach((listener) => listener(current));
  };
  // With a block interval of 0, the job of a send publishes after the result. With blocks, the block job reads the state.
  const afterSend = async (settled: Promise<unknown>): Promise<void> => {
    if (blockMs === 0) {
      await settled;
      await publish();
    }
  };
  const context = { world, tables, run, afterSend, fillerGuard };

  const tick = async (): Promise<void> => {
    chainTime.tick();
    await publish();
  };

  // The page sees the chain one block late: each block first publishes the snapshot that the previous block read (demo.md *Blocks*, **Snapshot**).
  const block = async (): Promise<void> => {
    listeners.forEach((listener) => {
      try {
        listener(current);
      } catch (error) {
        onError(error);
      }
    });
    chainTime.tick();
    tables.foldBlock(await blocks.runBlock());
    await check();
  };

  const stopTicks = blockMs === 0 ? timer.every(TICK_MS, () => {
    run(tick).catch(onError);
  }) : timer.every(blockMs, () => {
    run(block).catch(onError);
  });

  return {
    snapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    ...createPlayerActions(context),
    openTable: async (opener, params) => {
      // The serial job ends after the send. The open settles at its finality block, or in a later job at its expiry time.
      const { settled } = await run(async () => {
        const sent = await lobby.openTable(opener, params);
        await afterSend(sent.traced);

        return sent;
      });

      return settled;
    },
    // Each result of the simulated chain comes in its send or at its finality block, so it is final (demo.md *Blocks*).
    settle: async (_table, result) => result,
    chainName: null,
    testControls: {
      ...createFaucets(context),
      setNextCards: createSetNextCards(context),
      sendNextCards: createSendNextCards(context),
      // With blocks, the move reads the upkeep state, and the next block shows the new chain time (demo.md *Chain time*).
      moveChainTime: (seconds) =>
        run(async () => {
          chainTime.moveBy(seconds);
          await (blockMs === 0 ? publish() : check());
        }),
    },
    testKeys: null,
    messageLog: tables.log,
    blockNumber: blocks.current,
    stopOpenReplies: lobby.stopOpenReplies,
    stop: stopTicks,
  };
};
