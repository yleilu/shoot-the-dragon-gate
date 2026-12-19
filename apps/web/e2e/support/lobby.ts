import { expect, type Locator, type Page } from '@playwright/test';

/** The rows of the table list of the lobby page. */
export const tableRows = (page: Page): Locator => page.locator('[data-testid^="table-row-"]');

/** The stepper `label` of the open form, for example "Max seats". */
export const stepper = (page: Page, label: string): Locator => page.getByTestId('open-form').getByRole('group', { name: label });

/** Clicks the − or + button of the stepper `label` in the open form until it shows `value`. */
export const setStepper = async (page: Page, label: string, value: number): Promise<void> => {
  const shown = stepper(page, label).getByRole('status');
  const current = Number(await shown.textContent());
  const button = stepper(page, label).getByRole('button', { name: value < current ? 'Decrease' : 'Increase' });
  const clicks = Array.from({ length: Math.abs(value - current) });

  await clicks.reduce<Promise<void>>(async (previous) => {
    await previous;
    await button.click();
  }, Promise.resolve());
  await expect(shown).toHaveText(String(value));
};

/** The open button of the open form. */
export const openButton = (page: Page): Locator => page.getByTestId('open-form').getByRole('button', { name: 'Open table' });

/** Clicks the open button of the open form. */
export const openTable = (page: Page): Promise<void> => openButton(page).click();

/** Clicks "Open" on the row of the table with the label `label` in the table list. */
export const openTablePage = async (page: Page, label: string): Promise<void> => {
  await tableRows(page).filter({ hasText: label }).getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('next-step')).toBeVisible();
};
