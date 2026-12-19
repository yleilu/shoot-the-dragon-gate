import type { Clock, Timer } from '../clock';
import { createSerialRunner } from '../serial';
import type { SerialRunner } from '../serial';
import type { ActionResult, ChainConnection, ChainSnapshot, OpenLogEntry, TableParamsInput, TableView, TestControls } from '../types';
import { createPlayerActions } from './actions';
import { createFaucets } from './faucet';
import { createMaintainer } from './maintainer';
import { createSetNextCards } from './next-cards';
import { readSnapshot } from './snapshot';
import { startSimulated } from './start';
import { createTableRegistry } from './tables';
import { createChainTime } from './time';

export interface SimulatedOptions {
  readonly clock: Clock;
  readonly timer: Timer;
  readonly maintainerTon?: bigint;
  /** The version of the test table. A test sets a version that differs from the console. */
  readonly testTableVersion?: string;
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
  readonly stop: () => void;
}

const TICK_MS = 1e3;

const secondsOf = (ms: number): number => Math.floor(ms / 1e3);

const TEST_TABLE_LABEL = 'Test table';

// WIP not final: docs/specs/demo.md Chain connection, tracked in M3 — the open of a table arrives in Task 9
const NOT_BUILT: ActionResult = { ok: false, exitCode: -1, name: 'NotBuilt' };
const openNotBuilt = (opener: string, params: TableParamsInput): Promise<OpenLogEntry> =>
  Promise.resolve({ queryId: 0n, opener, params, result: NOT_BUILT });
// WIP end: docs/specs/demo.md Chain connection

/**
 * Starts the simulated chain connection: a `@ton/sandbox` chain in the browser with the start
 * funding, the jetton, GameLobby and the test table. A tick runs every second.
 *
 * @param options - The clock and the timer of the ticks, and an optional maintainer start funding.
 */
export const createSimulatedChain = async (options: SimulatedOptions): Promise<SimulatedChain> => {
  const {
    clock,
    timer,
    maintainerTon,
    testTableVersion,
    run = createSerialRunner(),
    onError = (error) => console.error(error),
  } = options;
  const world = await startSimulated({ nowSeconds: secondsOf(clock.now()), maintainerTon, testTableVersion });
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  const tables = createTableRegistry(world);
  await tables.add(world.testTable, { label: TEST_TABLE_LABEL, isTestTable: true });
  const chainTime = createChainTime(world.blockchain, clock);
  const maintainer = createMaintainer({ world, tables });
  const views = (): readonly TableView[] =>
    tables.views().map((view) => ({ ...view, lastTimeout: maintainer.lastTimeout(view.address) }));
  const read = (): Promise<ChainSnapshot> =>
    readSnapshot(world, chainTime.offset(), views(), maintainer.timeoutsSent());
  let current = await read();

  // Runs inside each serial job, after its transaction or its tick (demo.md, Simulated maintainer).
  const publish = async (): Promise<void> => {
    await maintainer.check();
    await tables.refresh();
    current = await read();
    listeners.forEach((listener) => listener(current));
  };
  const context = { world, tables, run, publish };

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
    openTable: openNotBuilt,
    testControls: {
      ...createFaucets(context),
      setNextCards: createSetNextCards(context),
      moveChainTime: (seconds) =>
        run(async () => {
          chainTime.moveBy(seconds);
          await publish();
        }),
    },
    messageLog: tables.log,
    stop: stopTicks,
  };
};
