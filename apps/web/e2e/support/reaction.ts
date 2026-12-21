import { expect, type Locator, type Page } from '@playwright/test';
import type { HandleTable } from '../../src/chain/simulated/test-handle';
import { messageLog } from './console';
import { tableState } from './flow';

/**
 * The reaction that a misuse test expects (demo.md *Reactions*). `code` is the code and its name,
 * for example `1203 JoinBelowBlind`. `why` and `fix` are the lines with no "Why: " and "Fix: ".
 * The coverage test of the error table reads `code` from the misuse tests.
 */
export interface ExpectedReaction {
  readonly code: string;
  readonly why: string;
  readonly fix: string;
}

/** Checks the three lines of a refusal in the reaction with the `data-testid` `testId`. */
export const expectReaction = async (scope: Page | Locator, testId: string, { code, why, fix }: ExpectedReaction): Promise<void> => {
  await expect(scope.getByTestId(testId)).toHaveText(code);
  await expect(scope.getByTestId(`${testId}-why`)).toHaveText(`Why: ${why}`);
  await expect(scope.getByTestId(`${testId}-fix`)).toHaveText(`Fix: ${fix}`);
};

/** Waits until the reaction with the `data-testid` `testId` shows a result, not "sending". */
export const settledReaction = async (scope: Page | Locator, testId: string): Promise<void> => {
  await expect(scope.getByTestId(testId)).not.toHaveText(/^(sending)?$/);
};

/** The parts of the table state that a refused action must not change. */
export const stateOf = async (page: Page, table: string): Promise<Pick<HandleTable, 'seats' | 'balances' | 'pot' | 'roundId' | 'turn'>> => {
  const { seats, balances, pot, roundId, turn } = await tableState(page, table);

  return { seats, balances, pot, roundId, turn };
};

/** Gives the number of messages in the log, so that a test can check that a console refusal sends nothing. */
export const logLength = async (page: Page): Promise<number> => (await messageLog(page)).length;

/**
 * Checks the hint of a disabled control in both ways (demo.md *Disabled controls*). The control is
 * marked with `aria-disabled`, not with the attribute `disabled`. The pointer on its holder shows
 * the hint, because the control gets no pointer events. The keyboard focus on the control shows the
 * hint too, and the key Enter sends no message.
 */
export const expectHint = async (page: Page, control: Locator, text: string): Promise<void> => {
  await expect(control).toHaveAttribute('aria-disabled', 'true');
  await expect(control).not.toHaveAttribute('disabled');
  // A press of the pointer on the control, before this check, left the focus on it.
  await control.blur();
  await control.locator('xpath=ancestor::*[@data-hint][1]').hover();
  await expect(page.getByRole('tooltip')).toHaveText(text);
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  await control.focus();
  await expect(control).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText(text);
  await control.press('Enter');
  await control.press('Space');
  await expect(control).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('tooltip')).toHaveText(text);
  await control.blur();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
};

export type BalanceAction = 'Deposit' | 'Withdraw';

/**
 * Opens the Move DGS popover of `name` in `direction`: the row button when no dialog is open, else
 * the radio of the direction toggle. Gives the dialog.
 */
export const openMoveDgs = async (page: Page, name: string, direction: BalanceAction): Promise<Locator> => {
  const popover = page.getByRole('dialog');
  if ((await popover.count()) === 0) {
    await page.getByTestId(`move-${direction.toLowerCase()}-${name}`).click();
    await expect(popover.getByRole('radio', { name: direction, exact: true })).toBeChecked();
  } else {
    await popover.getByRole('radio', { name: direction, exact: true }).click();
  }

  return popover;
};

/**
 * Opens the Move DGS popover of `name` for `action`, types `text` and presses the submit button.
 * Waits for the reaction in the popover and leaves the popover open. Gives the popover.
 */
export const submitAmount = async (page: Page, name: string, action: BalanceAction, text: string): Promise<Locator> => {
  const popover = await openMoveDgs(page, name, action);
  await popover.getByRole('textbox').fill(text);
  await popover.getByTestId('move-dgs-submit').click();
  await settledReaction(popover, 'popover-result');

  return popover;
};

/** Closes the open popover. */
export const closePopover = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
};
