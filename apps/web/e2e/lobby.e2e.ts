import { openConsole } from './support/console';
import { openTable, setStepper, stepper, tableRows } from './support/lobby';
import { expect, test } from './support/test';

// The TON of a wallet shows 2 decimals, so the test compares whole cents. The brief allows ± 0.01.
const TON_TOLERANCE_CENTS = 1;

const FAUCET_TON_CENTS = 1000;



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


test('form values after a page change', async ({ page }) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');

  await form.getByRole('combobox').click();
  await page.getByRole('option', { name: /^Bob/ }).click();
  await form.getByLabel('Blind (DGS)').fill('2.5');
  await form.getByRole('button', { name: '15 s' }).click();
  await setStepper(page, 'Deck count', 3);
  await setStepper(page, 'Min players', 3);
  await setStepper(page, 'Max seats', 8);
  await openTable(page);
  await expect(page.getByTestId('open-result')).toHaveText('Table #0 is open');
  await setStepper(page, 'Max seats', 9);

  await page.evaluate(() => {
    window.location.hash = '#/table/none';
  });
  await expect(form).toBeHidden();
  await page.evaluate(() => {
    window.location.hash = '#/';
  });

  await expect(form).toBeVisible();
  await expect(form.getByRole('combobox')).toHaveText(/^Bob/);
  await expect(form.getByLabel('Blind (DGS)')).toHaveValue('2.5');
  await expect(form.getByRole('button', { name: '15 s' })).toHaveAttribute('aria-pressed', 'true');
  await expect(stepper(page, 'Deck count').getByRole('status')).toHaveText('3');
  await expect(stepper(page, 'Min players').getByRole('status')).toHaveText('3');
  await expect(stepper(page, 'Max seats').getByRole('status')).toHaveText('9');
  await expect(form.getByTestId('open-result-params')).toHaveText(
    'Sent: deck count 3 · min players 3 · max seats 8 · blind 2.5 · turn time 15 s',
  );
});
