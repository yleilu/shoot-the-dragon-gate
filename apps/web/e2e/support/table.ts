import { expect, type Locator, type Page } from '@playwright/test';
import { openConsole, setNextCards } from './console';
import type { OpenConsoleOptions } from './console';

const TABLE_HASH = /^#\/table\/(.+)$/;

export type RowAction = 'Join' | 'Leave' | 'Shoot' | 'Pass';

export interface SeatTwoOptions {
  readonly first: string;
  readonly second: string;
  /** The card values of the next-card queue. */
  readonly queue: readonly number[];
  /** The DGS amount that each of the two players deposits. */
  readonly deposits?: string;
}

/** The row of a player, seated or on the bench. */
export const playerRow = (page: Page, name: string): Locator =>
  page.locator(`[data-testid="seated-row-${name}"], [data-testid="bench-row-${name}"]`);

/** Reads the address of the table of the page from the hash. */
export const tableOfPage = async (page: Page): Promise<string> => {
  const hash = await page.evaluate(() => window.location.hash);
  const match = TABLE_HASH.exec(hash);
  if (match === null || match[1] === undefined) {
    throw new Error(`The hash ${hash} names no table`);
  }

  return match[1];
};

/**
 * Opens the console, clicks "Open" on the test table and returns the table address from the hash.
 *
 * @param page - The page of the test.
 * @param options - The options of `openConsole`.
 * @returns The raw address of the test table.
 */
export const openTestTable = async (page: Page, options: OpenConsoleOptions = {}): Promise<string> => {
  await openConsole(page, options);
  await page
    .locator('[data-testid^="table-row-"]')
    .filter({ hasText: 'Test table' })
    .getByRole('button', { name: 'Open' })
    .click();
  await expect(page.getByTestId('next-step')).toBeVisible();

  return tableOfPage(page);
};

/** Clicks a row action of a player and waits for the result of that action in the row. */
export const rowAction = async (page: Page, name: string, action: RowAction): Promise<void> => {
  await playerRow(page, name).getByRole('button', { name: action, exact: true }).click();
  await expect(page.getByTestId(`row-result-${name}`)).not.toHaveText(/^(sending)?$/);
};

const sendFromPopover = async (page: Page, trigger: string, name: string, label: string, amount: string): Promise<void> => {
  await page.getByTestId(`${trigger}-${name}`).click();
  const popover = page.getByRole('dialog');
  await popover.getByRole('textbox').fill(amount);
  await popover.getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByTestId(`row-result-${name}`)).toHaveText('ok');
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
};

/** Deposits `amount` DGS from the wallet of `name` to the table, through the wallet balance popover. */
export const deposit = (page: Page, name: string, amount: string): Promise<void> =>
  sendFromPopover(page, 'wallet-balance', name, 'Deposit', amount);

/** Withdraws `amount` DGS of `name` from the table, through the table balance popover. */
export const withdraw = (page: Page, name: string, amount: string): Promise<void> =>
  sendFromPopover(page, 'table-balance', name, 'Withdraw', amount);

/**
 * Each of the two players deposits `deposits` DGS, the queue is set, then `first` joins, then
 * `second` joins. So `first` is on turn with the first two cards of the queue.
 */
export const seatTwo = async (page: Page, options: SeatTwoOptions): Promise<void> => {
  const { first, second, queue, deposits = '50' } = options;
  const table = await tableOfPage(page);
  await deposit(page, first, deposits);
  await deposit(page, second, deposits);
  expect(await setNextCards(page, table, queue)).toEqual({ ok: true });
  await rowAction(page, first, 'Join');
  await expect(page.getByTestId(`seated-row-${first}`)).toBeVisible();
  await rowAction(page, second, 'Join');
  await expect(page.getByTestId(`seated-row-${second}`)).toBeVisible();
};
