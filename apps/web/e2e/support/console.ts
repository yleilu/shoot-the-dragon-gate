import { expect, type Page } from '@playwright/test';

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
