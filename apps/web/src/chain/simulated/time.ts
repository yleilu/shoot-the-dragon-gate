import type { Blockchain } from '@ton/sandbox';
import type { Clock } from '../clock';

export interface ChainTime {
  readonly tick: () => void;
  readonly moveBy: (seconds: number) => void;
  readonly offset: () => number;
}

/**
 * Keeps the chain time of a simulated chain: the browser clock plus a time offset, never back.
 *
 * @param blockchain - The chain whose `now` the ticks set.
 * @param clock - The browser clock, in milliseconds.
 */
export const createChainTime = (blockchain: Blockchain, clock: Clock): ChainTime => {
  let offset = 0;

  const tick = (): void => {
    blockchain.now = Math.max(blockchain.now ?? 0, Math.floor(clock.now() / 1e3) + offset);
  };

  return {
    tick,
    moveBy: (seconds) => {
      offset += seconds;
      tick();
    },
    offset: () => offset,
  };
};
