import type { Page } from '@playwright/test';
import { messageLog } from './support/console';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Move DGS popover*: the buttons of the row, the direction toggle, the quick amounts and the confirming state.

const BLOCK_MS = 400;
// A limit on the blocks until a result, so that a send that never ends fails the test. Provisional, not measured.
const MAX_BLOCKS = 30;

const blockNumber = (page: Page): Promise<number> => page.evaluate(() => window.__stdgSim.blockNumber());

/** Moves the fake clock one block interval and waits until that block starts. */
const nextBlock = async (page: Page): Promise<void> => {
  const next = (await blockNumber(page)) + 1;
  await page.clock.runFor(BLOCK_MS);
  await expect.poll(() => blockNumber(page)).toBe(next);
};

/** Runs blocks until the reaction of the popover shows a result. */
const blocksUntilResult = async (page: Page): Promise<void> => {
  const result = page.getByTestId('popover-result');
  for (let blocks = 0; blocks < MAX_BLOCKS; blocks += 1) {
    if (!/^(sending)?$/.test((await result.textContent()) ?? '')) {
      return;
    }
    await nextBlock(page);
  }
  throw new Error(`The popover showed no result in ${MAX_BLOCKS} blocks`);
};

const textOf = async (page: Page, testId: string): Promise<string> => (await page.getByTestId(testId).textContent()) ?? '';

test('demo#1 popover parts: the buttons of the row open one popover with a direction toggle', async ({ page }) => {
  await openTestTable(page, { blockMs: BLOCK_MS });
  const wallet = await textOf(page, 'wallet-balance-Alice');
  const table = await textOf(page, 'table-balance-Alice');
  const popover = page.getByRole('dialog');
  const direction = popover.getByRole('radiogroup', { name: 'Direction' });
  const amount = popover.getByRole('textbox');
  const submit = popover.getByTestId('move-dgs-submit');

  await page.getByTestId('move-deposit-Alice').click();

  await expect(direction.getByRole('radio')).toHaveCount(2);
  await expect(direction.getByRole('radio', { name: 'Deposit' })).toBeChecked();
  await expect(popover).toContainText(`In wallet: ${wallet} DGS`);
  await direction.getByRole('radio', { name: 'Withdraw' }).click();
  await expect(popover).toContainText(`In table: ${table} DGS`);
  await popover.getByRole('button', { name: 'Max' }).click();
  await expect(amount).toHaveValue(table);
  await direction.getByRole('radio', { name: 'Deposit' }).click();
  await popover.getByRole('button', { name: 'Max' }).click();
  await expect(amount).toHaveValue(wallet);
  await popover.getByRole('button', { name: '1 blind (1.00)' }).click();
  await expect(amount).toHaveValue('1.00');
  await popover.getByRole('button', { name: '5 blinds (5.00)' }).click();
  await expect(amount).toHaveValue('5.00');

  await amount.fill('10');
  await expect(submit).toHaveText('Deposit 10 DGS');
  await direction.getByRole('radio', { name: 'Withdraw' }).click();
  await expect(submit).toHaveText('Withdraw 10 DGS');
  await amount.fill('');
  await expect(submit).toHaveText('Withdraw');
  await direction.getByRole('radio', { name: 'Deposit' }).click();
  await expect(submit).toHaveText('Deposit');

  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await page.getByTestId('move-withdraw-Alice').click();

  await expect(direction.getByRole('radio', { name: 'Withdraw' })).toBeChecked();
  await expect(amount).toHaveValue('');
  const colors = await page.getByTestId('move-withdraw-Alice').evaluate((button) => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--acc)';
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();

    return { border: getComputedStyle(button).borderTopColor, accent };
  });
  expect(colors.border).not.toBe(colors.accent);

  await page.keyboard.press('Escape');
  await page.getByTestId('move-deposit-Alice').click();
  await amount.fill('10');
  await submit.click();

  await expect(submit).toHaveText('Confirming…');
  await expect(submit.locator('[data-slot="spinner"]')).toBeVisible();
  const locked = [
    ...(await direction.getByRole('radio').all()),
    amount,
    popover.getByRole('button', { name: 'Max' }),
    popover.getByRole('button', { name: '1 blind (1.00)' }),
    popover.getByRole('button', { name: '5 blinds (5.00)' }),
  ];
  await Promise.all(locked.map((control) => expect(control).toHaveAttribute('aria-disabled', 'true')));

  await blocksUntilResult(page);

  await expect(popover.getByTestId('popover-result')).toHaveText(`ok · Table ${table} → 10.00 DGS`);
  await expect(page.getByTestId('balance-readout-Alice')).toHaveText(/^TON \d+\.\d{2} · Wallet 190\.00 DGS → Table 10\.00 DGS$/);
});

test('demo#1 the 1203 fix button opens the popover in Deposit with the short amount and sends nothing', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Carol', '0.999999999');
  await rowAction(page, 'Carol', 'Join');
  await expect(page.getByTestId('row-result-Carol')).toHaveText('1203 JoinBelowBlind');
  const sent = (await messageLog(page)).length;
  const fix = page.getByRole('button', { name: 'Deposit 0.000000001 DGS', exact: true });
  const popover = page.getByRole('dialog');

  await expect(popover).toHaveCount(0);
  await fix.click();

  await expect(popover).toBeVisible();
  await expect(popover.getByRole('radiogroup', { name: 'Direction' }).getByRole('radio', { name: 'Deposit' })).toBeChecked();
  await expect(popover.getByRole('textbox')).toHaveValue('0.000000001');
  expect((await messageLog(page)).length).toBe(sent);
});

test('demo#1 a row button after the 1203 fix button opens with an empty field, and a second fix press sets the short amount again', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Carol', '0.999999999');
  await rowAction(page, 'Carol', 'Join');
  const popover = page.getByRole('dialog');
  const direction = popover.getByRole('radiogroup', { name: 'Direction' });
  const amount = popover.getByRole('textbox');
  const fix = page.getByRole('button', { name: 'Deposit 0.000000001 DGS', exact: true });

  await fix.click();
  await expect(amount).toHaveValue('0.000000001');

  await page.getByTestId('move-withdraw-Carol').click();
  await expect(direction.getByRole('radio', { name: 'Withdraw' })).toBeChecked();
  await expect(amount).toHaveValue('');

  await fix.click();
  await expect(direction.getByRole('radio', { name: 'Deposit' })).toBeChecked();
  await expect(amount).toHaveValue('0.000000001');
});

test('demo#1 the 1203 fix button sets the short amount while the popover is open in Deposit', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Carol', '0.999999999');
  await rowAction(page, 'Carol', 'Join');
  const amount = page.getByRole('dialog').getByRole('textbox');

  await page.getByTestId('move-deposit-Carol').click();
  await amount.fill('7');
  await page.getByRole('button', { name: 'Deposit 0.000000001 DGS', exact: true }).click();

  await expect(amount).toHaveValue('0.000000001');
});

test('demo#1 the focused button of the Move DGS group is above the joined edge of the other button', async ({ page }) => {
  await openTestTable(page);
  const deposit = page.getByTestId('move-deposit-Alice');
  // The child of the group that holds the button.
  const holderZ = (): Promise<string> => deposit.evaluate((button) => getComputedStyle(button.closest('[data-slot="button-group"] > *') ?? button).zIndex);
  // The positive case: with no focus, the holder has no lift.
  expect(await holderZ()).toBe('auto');

  await deposit.focus();

  await expect.poll(holderZ).toBe('10');
});

test('demo#1 Escape closes the popover and the focus returns to the row button that opened it', async ({ page }) => {
  await openTestTable(page);
  const button = page.getByTestId('move-withdraw-Alice');

  await button.focus();
  await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('move-deposit-Alice')).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  // The focus return of the popover runs in a timer of 0 ms, and the page has a fake clock.
  await page.clock.runFor(1);

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('demo#1 the 1203 fix button opens the popover with the focus in the amount field', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Carol', '0.999999999');
  await rowAction(page, 'Carol', 'Join');

  await page.getByRole('button', { name: 'Deposit 0.000000001 DGS', exact: true }).click();

  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
});

test('demo#1 after a press outside the popover, the pressed field keeps the focus', async ({ page }) => {
  await openTestTable(page);
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.id = 'outside-field';
    document.body.append(field);
  });

  await page.getByTestId('move-deposit-Alice').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('#outside-field').click();
  // The focus return of the popover runs in a timer of 0 ms, and the page has a fake clock.
  await page.clock.runFor(1);

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#outside-field')).toBeFocused();
});
