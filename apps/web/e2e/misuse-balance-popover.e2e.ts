import type { Page } from '@playwright/test';
import { tableState } from './support/flow';
import { closePopover, expectReaction, logLength, submitAmount } from './support/reaction';
import type { BalanceAction, ExpectedReaction } from './support/reaction';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Misuse cases* 20 to 24: the Deposit and the Withdraw of the balance popovers.

/** The balances that a refused Deposit or Withdraw must not change: the wallet and the table balances. */
const balancesOf = async (page: Page, table: string): Promise<readonly unknown[]> => [
  await page.getByTestId('wallet-balance-Alice').textContent(),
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

test('demo#8 case 23: a Withdraw of a seated player, also above the player balance, is refused with 1500', async ({ page }) => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '5');
  await rowAction(page, 'Alice', 'Join');

  await expectPopoverRefusal(page, table, 'Withdraw', '6', {
    code: '1500 SeatedWithdraw',
    why: 'Alice has seat 1. A seated player cannot withdraw.',
    fix: 'Press Leave, then withdraw.',
  });
});

test('demo#8 an accepted Deposit shows ok in the popover and in the row', async ({ page }) => {
  await openTestTable(page);

  const popover = await submitAmount(page, 'Alice', 'Deposit', '5');

  await expect(popover.getByTestId('popover-result')).toHaveText('ok');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
});
