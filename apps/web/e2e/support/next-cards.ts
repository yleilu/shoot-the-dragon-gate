import { expect, type Locator, type Page } from '@playwright/test';
import type { LoggedMessage } from '../../src/chain/simulated/chain';
import { messageLog } from './console';

export type Preset = 'Inside' | 'Post' | 'Equal' | 'Adjacent';

/** The button "Next cards…" of the test controls. Its name can end with the queue mark. */
export const nextCardsButton = (page: Page): Locator =>
  page.getByTestId('test-controls').getByRole('button', { name: /^Next cards…/ });

/** The popover of the next cards control. */
export const nextCardsPopover = (page: Page): Locator => page.getByTestId('next-cards-popover');

/** Opens the popover of the next cards control, when it is not open. */
export const openNextCards = async (page: Page): Promise<Locator> => {
  const popover = nextCardsPopover(page);
  if ((await popover.count()) === 0) {
    await nextCardsButton(page).click();
  }
  await expect(popover).toBeVisible();

  return popover;
};

/** Closes the popover of the next cards control. */
export const closeNextCards = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await expect(nextCardsPopover(page)).toHaveCount(0);
};

const setNextCardsMessages = async (page: Page): Promise<readonly LoggedMessage[]> =>
  (await messageLog(page)).filter(({ op }) => op === 'SetNextCards');

/** The last `SetNextCards` of the message log. */
export const lastSetNextCards = async (page: Page): Promise<LoggedMessage> => {
  const last = (await setNextCardsMessages(page)).at(-1);
  if (last === undefined) {
    throw new Error('The message log holds no SetNextCards');
  }

  return last;
};

/**
 * Clicks "Send" or "Clear" in the open popover, and waits for the new `SetNextCards` in the
 * message log and for the message result of the popover.
 */
export const sendFromPopover = async (page: Page, button: 'Send' | 'Clear'): Promise<LoggedMessage> => {
  const popover = nextCardsPopover(page);
  const before = (await setNextCardsMessages(page)).length;

  await popover.getByRole('button', { name: button, exact: true }).click();

  await expect.poll(async () => (await setNextCardsMessages(page)).length).toBe(before + 1);
  // The message result shows "sending" until the result of the send comes.
  await expect(popover.getByTestId('next-cards-message')).not.toHaveText(/^(sending)?$/);

  return lastSetNextCards(page);
};

/** Selects a rank by its name (A, 2 to 10, J, Q, K) in a rank select of the open popover. */
export const selectRank = async (page: Page, select: 'Gate 1' | 'Gate 2' | 'Hit card', rank: string): Promise<void> => {
  await nextCardsPopover(page).getByLabel(select, { exact: true }).selectOption({ label: rank });
};
