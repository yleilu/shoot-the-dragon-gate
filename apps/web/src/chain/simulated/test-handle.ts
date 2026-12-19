import type { ActionResult, ChainSnapshot } from '../types';
import type { LoggedMessage, SimulatedChain } from './chain';

/** The read handle of the browser tests (demo.md *Test controls*). It has no access to the maintainer wallet. */
export interface SimulatedTestHandle {
  readonly messageLog: () => readonly LoggedMessage[];
  readonly chainTime: () => ChainSnapshot['chainTime'];
  readonly setNextCards: (table: string, values: readonly number[]) => Promise<ActionResult>;
}

declare global {
  interface Window {
    __stdgSim: SimulatedTestHandle;
  }
}

/** Sets `window.__stdgSim`, so that a browser test reads the message log and the chain time. */
export const installTestHandle = (chain: SimulatedChain): void => {
  window.__stdgSim = {
    messageLog: () => chain.messageLog(),
    chainTime: () => chain.snapshot().chainTime,
    setNextCards: (table, values) => chain.testControls.setNextCards(table, values),
  };
};
