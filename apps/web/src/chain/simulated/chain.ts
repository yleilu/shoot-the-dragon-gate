import type { Clock, Timer } from '../clock';
import { createSerialRunner } from '../serial';
import type { SerialRunner } from '../serial';
import type { ChainConnection, ChainSnapshot, TableView, TestControls } from '../types';
import { createPlayerActions } from './actions';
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
}

export interface SimulatedChain extends ChainConnection {
  readonly testControls: TestControls;
  readonly messageLog: () => readonly LoggedMessage[];
  /** The stop of the open replies for misuse case 42 (`demo.md` *Terms*, *Test handle*). One time only. */
  readonly stopOpenReplies: () => void;
  readonly stop: () => void;
}

const TICK_MS = 1e3;

const secondsOf = (ms: number): number => Math.floor(ms / 1e3);

const TEST_TABLE_LABEL = 'Test table';

/**
 * Starts the simulated chain connection: a `@ton/sandbox` chain in the browser with the start
 * funding, the jetton, GameLobby and the test table. A tick runs every second.
 *
 * @param options - The clock and the timer of the ticks, an optional maintainer start funding and an
 *   optional started world.
 */
export const createSimulatedChain = async (options: SimulatedOptions): Promise<SimulatedChain> => {
  const {
    clock,
    timer,
    // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the chain stores the block interval and makes no blocks yet
    blockMs = 0,
    // WIP end: docs/specs/demo.md Blocks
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
  const tables = createTableRegistry(world);
  await tables.add(world.testTable, { label: TEST_TABLE_LABEL, isTestTable: true });
  const chainTime = createChainTime(world.blockchain, clock);
  const fillerGuard = createFillerGuard(createSendList(world, tables), tables);
  const maintainer = createMaintainer({ world, tables, fillerGuard });
  const views = (): readonly TableView[] =>
    tables.views().map((view) => ({ ...view, lastTimeout: maintainer.lastTimeout(view.address) }));
  const lobby = createLobby({ world, tables });
  const read = (): Promise<ChainSnapshot> =>
    readSnapshot(world, chainTime.offset(), views(), maintainer.timeoutsSent(), lobby.openLog(), lobby.pendingOpen());
  let current = await read();

  // Runs inside each serial job, after its transaction or its tick (demo.md, Simulated maintainer).
  const publish = async (): Promise<void> => {
    lobby.expireOpens();
    await maintainer.check();
    await tables.refresh();
    current = await read();
    listeners.forEach((listener) => listener(current));
  };
  const context = { world, tables, run, publish, fillerGuard };

  const tick = async (): Promise<void> => {
    chainTime.tick();
    await publish();
  };

  const stopTicks = timer.every(TICK_MS, () => {
    run(tick).catch(onError);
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
      // The serial job ends after the send. An open with no result settles in a later job, at its expiry time.
      const { settled } = await run(async () => {
        const sent = await lobby.openTable(opener, params);
        await publish();

        return sent;
      });

      return settled;
    },
    // The simulated chain applies each message in its send, so each result is final (demo.md *Reactions*).
    settle: async (_table, result) => result,
    chainName: null,
    testControls: {
      ...createFaucets(context),
      setNextCards: createSetNextCards(context),
      sendNextCards: createSendNextCards(context),
      moveChainTime: (seconds) =>
        run(async () => {
          chainTime.moveBy(seconds);
          await publish();
        }),
    },
    testKeys: null,
    messageLog: tables.log,
    stopOpenReplies: lobby.stopOpenReplies,
    stop: stopTicks,
  };
};
