import { chainTime } from './support/console';
import { deposit, openTestTable, playerRow, rowAction, seatTwo } from './support/table';
import { expect, test } from './support/test';

const PLAYERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;

const ROW_ACTIONS = ['Join', 'Leave', 'Shoot', 'Pass'] as const;

// Bob is on turn with the gates 3♠ and 9♠ (card values 2 and 8).
const BOB_FIRST = { first: 'Bob', second: 'Alice', queue: [2, 8] } as const;

test('demo#1 a table page shows the player rows with each action and the status bar', async ({ page }) => {
  await openTestTable(page);
  const startTime = await chainTime(page);

  await expect(page.locator('[data-testid^="bench-row-"]')).toHaveCount(PLAYERS.length);
  await Promise.all(
    PLAYERS.flatMap((name) =>
      ROW_ACTIONS.map((action) =>
        expect(playerRow(page, name).getByRole('button', { name: action, exact: true })).toBeVisible(),
      ),
    ),
  );

  await page.getByTestId('wallet-balance-Alice').click();
  await expect(page.getByRole('dialog')).toContainText('Deposit');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByTestId('table-balance-Alice').click();
  await expect(page.getByRole('dialog')).toContainText('Withdraw');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await expect(page.getByTestId('status-bar')).toBeVisible();
  expect(await chainTime(page)).toBe(startTime);
});

test('demo#1 a balance popover warns on a text that is not a DGS amount and sends nothing', async ({ page }) => {
  await openTestTable(page);
  await page.getByTestId('wallet-balance-Alice').click();
  const popover = page.getByRole('dialog');

  await popover.getByRole('textbox').fill('1.5.0');
  await popover.getByRole('button', { name: 'Deposit', exact: true }).click();

  await expect(popover).toContainText('⚠ not a DGS amount');
  await expect(page.getByTestId('row-result-Alice')).toBeEmpty();
});

test('table-flow#1 a Join seats the player and a Leave removes the seat', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Alice', '1');

  await rowAction(page, 'Alice', 'Join');

  await expect(page.getByTestId('seated-row-Alice')).toBeVisible();
  await expect(page.getByTestId('bench-row-Alice')).toHaveCount(0);

  await rowAction(page, 'Alice', 'Leave');

  await expect(page.getByTestId('bench-row-Alice')).toBeVisible();
  await expect(page.getByTestId('seated-row-Alice')).toHaveCount(0);

  await seatTwo(page, BOB_FIRST);

  await expect(page.locator('[data-testid^="seated-row-"]')).toHaveText([/Bob/, /Alice/]);
});

test('demo#1 the round area shows the round of the player on turn', async ({ page }) => {
  await openTestTable(page);

  await seatTwo(page, BOB_FIRST);

  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', '2');
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', '8');
  await expect(page.getByTestId('hit-card')).toHaveAttribute('data-value', '');
  await expect(page.getByTestId('pot-number')).toHaveText('1');
  await expect(page.getByTestId('pot-size')).toHaveText('1.00');
  await expect(page.getByTestId('pot-paid')).toHaveText('1 / 2');
  await expect(page.getByTestId('seat-ring').locator('[data-testid^="ring-seat-"]').first()).toHaveAttribute(
    'data-testid',
    'ring-seat-Bob',
  );

  await page.getByTestId('ring-seat-Bob').hover();

  await expect(page.getByTestId('ring-detail-Bob')).toBeVisible();
  await expect(page.getByTestId('ring-detail-Bob')).toContainText('paid');

  await page.getByTestId('pot-size').hover();

  await expect(page.getByTestId('ring-detail-Bob')).toHaveCount(0);
  await expect(page.getByTestId('next-step')).toContainText('Shoot or Pass for Bob');
});

test('demo#1 a refused row action shows the exit code', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, BOB_FIRST);

  await rowAction(page, 'Alice', 'Pass');

  await expect(page.getByTestId('row-result-Alice')).toHaveText('1301 NotOnTurn');
});
