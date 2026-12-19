import { expect, type Page } from '@playwright/test';
import type { LoggedMessage } from '../../src/chain/simulated/chain';
import type { ActionResult } from '../../src/chain/types';

/** The fake time that each browser test starts at. */
export const START_TIME = new Date('2026-12-19T12:00:00Z');

const ONE_SECOND_MS = 1000;

export interface OpenConsoleOptions {
  readonly maintainerTon?: string;
}

/**
 * Installs the fake clock, pauses it at `START_TIME`, and opens the console.
 * The fake time never moves by itself, only through `tick`.
 */
export const openConsole = async (page: Page, options: OpenConsoleOptions = {}): Promise<void> => {
  const { maintainerTon } = options;
  const path = maintainerTon === undefined ? '/' : `/?maintainerTon=${encodeURIComponent(maintainerTon)}`;

  await page.clock.install({ time: new Date(START_TIME.getTime() - ONE_SECOND_MS) });
  await page.clock.pauseAt(START_TIME);
  await page.goto(path);
  await expect(page.getByTestId('status-bar')).toBeVisible();
};

/** Moves the fake clock forward by `seconds` (default 1) and runs the due timers. */
export const tick = async (page: Page, seconds = 1): Promise<void> => {
  await page.clock.runFor(seconds * ONE_SECOND_MS);
};

/** Reads the message log of the simulated chain connection through `window.__stdgSim`. */
export const messageLog = (page: Page): Promise<readonly LoggedMessage[]> =>
  page.evaluate(() => window.__stdgSim.messageLog());

/** Reads the chain time in Unix seconds through `window.__stdgSim`. */
export const chainTime = (page: Page): Promise<number> => page.evaluate(() => window.__stdgSim.chainTime());

/** Sets the next-card queue of `table` to the card `values` through `window.__stdgSim`. */
export const setNextCards = (page: Page, table: string, values: readonly number[]): Promise<ActionResult> =>
  page.evaluate(([address, cards]) => window.__stdgSim.setNextCards(address, cards), [table, values] as const);
