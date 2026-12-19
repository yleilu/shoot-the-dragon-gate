import type { Clock, Timer } from '../clock';
import { createSerialRunner } from '../serial';
import type { ActionResult, ChainConnection, ChainSnapshot, OpenLogEntry, TableParamsInput, TestControls } from '../types';
import { readSnapshot } from './snapshot';
import { startSimulated } from './start';

export interface SimulatedOptions {
  readonly clock: Clock;
  readonly timer: Timer;
  readonly maintainerTon?: bigint;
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

// WIP not final: docs/specs/demo.md Chain connection, tracked in M3 — the actions and test controls arrive in Tasks 6 to 9
const NOT_BUILT: ActionResult = { ok: false, exitCode: -1, name: 'NotBuilt' };
const notBuilt = (): Promise<ActionResult> => Promise.resolve(NOT_BUILT);
const openNotBuilt = (opener: string, params: TableParamsInput): Promise<OpenLogEntry> =>
  Promise.resolve({ queryId: 0n, opener, params, result: NOT_BUILT });
const testControlsNotBuilt: TestControls = {
  setNextCards: notBuilt,
  moveChainTime: () => Promise.resolve(),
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
  const { clock, timer, maintainerTon } = options;
  const world = await startSimulated({ nowSeconds: secondsOf(clock.now()), maintainerTon });
  const run = createSerialRunner();
  const listeners = new Set<(snapshot: ChainSnapshot) => void>();
  const log: LoggedMessage[] = [];
  let current = await readSnapshot(world);

  const publish = async (): Promise<void> => {
    current = await readSnapshot(world);
    listeners.forEach((listener) => listener(current));
  };

  const tick = async (): Promise<void> => {
    const { blockchain } = world;
    blockchain.now = Math.max(blockchain.now ?? 0, secondsOf(clock.now()));
    await publish();
  };

  const stopTicks = timer.every(TICK_MS, () => {
    void run(tick);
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
    testControls: testControlsNotBuilt,
    messageLog: () => [...log],
    stop: stopTicks,
  };
};
