import type { Page } from '@playwright/test';
import { tableState } from './support/flow';
import { closePopover, expectReaction, logLength, openMoveDgs, settledReaction, submitAmount } from './support/reaction';
import type { BalanceAction, ExpectedReaction } from './support/reaction';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

/** The computed color of the muted text and of the selected fill: the page resolves each CSS variable. */
const resolved = (page: Page, property: 'color' | 'background-color', value: string): Promise<string> =>
  page.evaluate(
    ([name, css]) => {
      const probe = document.createElement('i');
      probe.style.setProperty(name ?? '', css ?? '');
      document.body.append(probe);
      const computed = getComputedStyle(probe).getPropertyValue(name ?? '');
      probe.remove();

      return computed;
    },
    [property, value],
  );
const mutedColor = (page: Page): Promise<string> => resolved(page, 'color', 'var(--muted-foreground)');
const selectedFill = (page: Page): Promise<string> => resolved(page, 'background-color', 'var(--acc-soft)');

// demo.md *Misuse cases* 20 to 24: the Deposit and the Withdraw of the balance popovers.

/** The balances that a refused Deposit or Withdraw must not change: the wallet and the table balances. */
const balancesOf = async (page: Page, table: string): Promise<readonly unknown[]> => [
  Number(await page.getByTestId('wallet-balance-Alice').textContent()),
  (await tableState(page, table)).balances,
];

/**
 * Sends `text` from the popover and checks the refusal: the full reaction below the amount field,
 * the same code and name in the result area of the row, and no change of a balance.
 */
const expectPopoverRefusal = async (
  page: Page,
  table: string,
  action: BalanceAction,
  text: string,
  expected: ExpectedReaction,
): Promise<void> => {
  const before = await balancesOf(page, table);

  const popover = await submitAmount(page, 'Alice', action, text);

  await expectReaction(popover, 'popover-result', expected);
  await expect(page.getByTestId('row-result-Alice')).toHaveText(expected.code);
  await expect(page.getByTestId('row-result-Alice-why')).toHaveCount(0);
  await closePopover(page);
  expect(await balancesOf(page, table)).toEqual(before);
};

test('demo#8 case 20: a Deposit above the wallet balance is refused by the jetton wallet with 47', async ({ page }) => {
  const table = await openTestTable(page);

  await expectPopoverRefusal(page, table, 'Deposit', '250', {
    code: '47 BalanceError',
    why: 'The wallet of Alice holds 200.00 DGS. The Deposit asks for 250.00 DGS.',
    fix: 'Deposit 200.00 DGS or less. Or press "+100 DGS" for Alice on the lobby page.',
  });
});

test('demo#8 case 20: a Deposit that "5 blinds (5.00)" fills above the wallet balance is refused with 47', async ({ page }) => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '197');
  const before = await balancesOf(page, table);

  const popover = await openMoveDgs(page, 'Alice', 'Deposit');
  await popover.getByRole('button', { name: '5 blinds (5.00)' }).click();
  await expect(popover.getByRole('textbox')).toHaveValue('5.00');
  await popover.getByTestId('move-dgs-submit').click();
  await settledReaction(popover, 'popover-result');

  await expectReaction(popover, 'popover-result', {
    code: '47 BalanceError',
    why: 'The wallet of Alice holds 3.00 DGS. The Deposit asks for 5.00 DGS.',
    fix: 'Deposit 3.00 DGS or less. Or press "+100 DGS" for Alice on the lobby page.',
  });
  await closePopover(page);
  expect(await balancesOf(page, table)).toEqual(before);
});

test('demo#8 cases 21 and 24: a Deposit or a Withdraw of 0 gets C7 and sends no message', async ({ page }) => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '5');
  const sent = await logLength(page);

  await expectPopoverRefusal(page, table, 'Deposit', '0', {
    code: 'C7 ZeroAmount',
    why: 'The amount is 0 DGS. The Deposit must move an amount greater than 0.',
    fix: 'Type an amount greater than 0.',
  });
  await expectPopoverRefusal(page, table, 'Withdraw', '0.00', {
    code: 'C7 ZeroAmount',
    why: 'The amount is 0 DGS. The Withdraw must move an amount greater than 0.',
    fix: 'Type an amount greater than 0.',
  });

  expect(await logLength(page)).toBe(sent);
});

test('demo#8 case 22: a Withdraw above the player balance of a player with no seat is refused with 1501', async ({ page }) => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '5');

  await expectPopoverRefusal(page, table, 'Withdraw', '6', {
    code: '1501 AboveBalance',
    why: 'The Withdraw asks for 6.00 DGS. The balance of Alice is 5.00 DGS.',
    fix: 'Withdraw 5.00 DGS or less.',
  });
});

const SEATED_WITHDRAW_HINT =
  'A seated player cannot withdraw. Press Leave first. Press to see the table refuse it: 1500 SeatedWithdraw.';

test('demo#8 case 23: the Withdraw of a seated player shows a muted option and a muted submit button with the hint, and the press is refused with 1500', async ({
  page,
}) => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '5');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('move-withdraw-Alice')).toBeEnabled();

  const popover = await openMoveDgs(page, 'Alice', 'Withdraw');
  const option = popover.getByRole('radio', { name: 'Withdraw' });
  const submit = popover.getByTestId('move-dgs-submit');

  // The positive case: the option of the Deposit direction is normal, so the muted look is a mark of the Withdraw option.
  await expect(popover.getByRole('radio', { name: 'Deposit' })).toHaveCSS('outline-style', 'none');
  for (const control of [option, submit]) {
    await expect(control).not.toHaveAttribute('aria-disabled', 'true');
    await expect(control).toHaveCSS('outline-style', 'dashed');
    await expect(control).toHaveCSS('color', await mutedColor(page));
    await control.blur();
    await control.locator('xpath=ancestor::*[@data-hint][1]').hover();
    await expect(page.getByRole('tooltip')).toHaveText(SEATED_WITHDRAW_HINT);
    await page.mouse.move(0, 0);
    await control.focus();
    await expect(page.getByRole('tooltip')).toHaveText(SEATED_WITHDRAW_HINT);
    await control.blur();
  }
  await expect(option).toBeChecked();
  await expect(option).toHaveCSS('background-color', await selectedFill(page));

  await closePopover(page);
  await expectPopoverRefusal(page, table, 'Withdraw', '6', {
    code: '1500 SeatedWithdraw',
    why: 'Alice has seat 1. A seated player cannot withdraw.',
    fix: 'Press Leave, then withdraw.',
  });
});

test('demo#8 an accepted Deposit shows the table balance before and after in the popover and in the row', async ({ page }) => {
  await openTestTable(page);

  const popover = await submitAmount(page, 'Alice', 'Deposit', '5');

  await expect(popover.getByTestId('popover-result')).toHaveText('ok · Table 0.00 → 5.00 DGS');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok · Table 0.00 → 5.00 DGS');
});
