import type { Locator, Page } from '@playwright/test';
import { openConsole } from './support/console';
import { expect, test } from './support/test';

// The TON of a wallet shows 2 decimals, so the test compares whole cents. The brief allows ± 0.01.
const TON_TOLERANCE_CENTS = 1;

const FAUCET_TON_CENTS = 1000;

const tableRows = (page: Page): Locator => page.locator('[data-testid^="table-row-"]');

/** Clicks the − or + button of the stepper `label` in the open form until it shows `value`. */
const setStepper = async (page: Page, label: string, value: number): Promise<void> => {
  const stepper = page.getByTestId('open-form').getByRole('group', { name: label });
  const shown = stepper.getByRole('status');
  const current = Number(await shown.textContent());
  const button = stepper.getByRole('button', { name: value < current ? 'Decrease' : 'Increase' });
  const clicks = Array.from({ length: Math.abs(value - current) });

  await clicks.reduce<Promise<void>>(async (previous) => {
    await previous;
    await button.click();
  }, Promise.resolve());
  await expect(shown).toHaveText(String(value));
};

const openTable = (page: Page): Promise<void> =>
  page.getByTestId('open-form').getByRole('button', { name: 'Open table' }).click();

test('demo#5 the faucet raises the TON and the DGS of a wallet', async ({ page }) => {
  await openConsole(page);
  const row = page.getByTestId('wallet-row-Bob');
  const ton = page.getByTestId('wallet-ton-Bob');
  await expect(page.getByTestId('wallet-dgs-Bob')).toHaveText('200.00');

  await row.getByRole('button', { name: '+100 DGS' }).click();

  await expect(page.getByTestId('wallet-dgs-Bob')).toHaveText('300.00');

  const cents = async (): Promise<number> => Math.round(Number(await ton.textContent()) * 100);
  const before = await cents();
  await row.getByRole('button', { name: '+10 TON' }).click();

  await expect
    .poll(async () => Math.abs((await cents()) - before - FAUCET_TON_CENTS))
    .toBeLessThanOrEqual(TON_TOLERANCE_CENTS);
});

test('table-flow#7 the lobby refuses a minimum of 1 player and opens a minimum of 2 with a maximum of 10', async ({
  page,
}) => {
  await openConsole(page);
  const result = page.getByTestId('open-result');
  const logRows = page.getByTestId('open-log').locator('[data-query-id]');

  await setStepper(page, 'Min players', 1);
  await openTable(page);

  await expect(result).toContainText('1001 MinPlayers');
  await expect(logRows).toHaveCount(1);
  await expect(logRows.first()).toContainText('1001');

  await setStepper(page, 'Min players', 2);
  await setStepper(page, 'Max seats', 10);
  await openTable(page);

  await expect(result).toHaveText('Table #0 is open');
  await expect(tableRows(page).filter({ hasText: 'Table #0' })).toHaveCount(1);
});

test('demo#4 the table list shows the test table first and the lobby table after it', async ({ page }) => {
  await openConsole(page);
  await expect(tableRows(page)).toHaveCount(1);
  await expect(tableRows(page).first()).toContainText('Test table');

  await openTable(page);

  await expect(tableRows(page)).toHaveCount(2);
  await expect(tableRows(page).nth(0)).toContainText('Test table');
  await expect(tableRows(page).nth(1)).toContainText('Table #0');
});

test('demo#1 the Open button opens the page of the table', async ({ page }) => {
  await openConsole(page);

  await tableRows(page).filter({ hasText: 'Test table' }).getByRole('button', { name: 'Open' }).click();

  await expect.poll(() => page.evaluate(() => window.location.hash)).toMatch(/^#\/table\//);
});

test('demo#1 the open form warns on a blind that is not a DGS amount and sends nothing', async ({ page }) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');

  await form.getByLabel('Blind (DGS)').fill('1.5.0');
  await openTable(page);

  await expect(form).toContainText('⚠ not a DGS amount');
  await expect(page.getByTestId('open-log').locator('[data-query-id]')).toHaveCount(0);
  await expect(tableRows(page)).toHaveCount(1);
});
