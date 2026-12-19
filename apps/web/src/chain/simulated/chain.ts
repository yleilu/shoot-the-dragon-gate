import type { Clock, Timer } from '../clock';
import { createSerialRunner } from '../serial';
import type { SerialRunner } from '../serial';
import type { ActionResult, ChainConnection, ChainSnapshot, OpenLogEntry, TableParamsInput, TestControls } from '../types';
import { readSnapshot } from './snapshot';
import { startSimulated } from './start';
import { createChainTime } from './time';

export interface SimulatedOptions {
  readonly clock: Clock;
  readonly timer: Timer;
  readonly maintainerTon?: bigint;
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

// WIP not final: docs/specs/demo.md Chain connection, tracked in M3 — the actions and the other test controls arrive in Tasks 7 to 9
const NOT_BUILT: ActionResult = { ok: false, exitCode: -1, name: 'NotBuilt' };
const notBuilt = (): Promise<ActionResult> => Promise.resolve(NOT_BUILT);
const openNotBuilt = (opener: string, params: TableParamsInput): Promise<OpenLogEntry> =>
  Promise.resolve({ queryId: 0n, opener, params, result: NOT_BUILT });
const testControlsNotBuilt: Omit<TestControls, 'moveChainTime'> = {
  setNextCards: notBuilt,
  faucetTon: notBuilt,
  faucetDgs: notBuilt,
  faucetMaintainer: notBuilt,
};
// WIP end: docs/specs/demo.md Chain connection

/**
 * Starts the simulated chain connection: a `@ton/sandbox` chain in the browser with the start
 * funding, the jetton, GameLobby and the test table. A tick runs every second.
 *
 * @param options - The clock and the timer of the ticks, and an optional maintainer start funding.
 */
export const createSimulatedChain = async (options: SimulatedOptions): Promise<SimulatedChain> => {
  const { clock, timer, maintainerTon, run = createSerialRunner(), onError = (error) => console.error(error) } = options;
  const world = await startSimulated({ nowSeconds: secondsOf(clock.now()), maintainerTon });
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  const log: LoggedMessage[] = [];
  const chainTime = createChainTime(world.blockchain, clock);
  let current = await readSnapshot(world, chainTime.offset());

  const publish = async (): Promise<void> => {
    current = await readSnapshot(world, chainTime.offset());
    listeners.forEach((listener) => listener(current));
  };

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
    deposit: notBuilt,
    withdraw: notBuilt,
    join: notBuilt,
    leave: notBuilt,
    shoot: notBuilt,
    pass: notBuilt,
    openTable: openNotBuilt,
    testControls: {
      ...testControlsNotBuilt,
      moveChainTime: (seconds) =>
        run(async () => {
          chainTime.moveBy(seconds);
          await publish();
        }),
    },
    messageLog: () => [...log],
    stop: stopTicks,
  };
};
