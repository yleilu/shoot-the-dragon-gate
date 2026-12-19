import { openConsole } from './support/console';
import { nextCardsButton, nextCardsPopover } from './support/next-cards';
import { expect, test } from './support/test';

test('demo#4 a lobby table disables the next cards control', async ({ page }) => {
  await openConsole(page);
  await page.getByTestId('open-form').getByRole('button', { name: 'Open table' }).click();
  await page
    .locator('[data-testid^="table-row-"]')
    .filter({ hasText: 'Table #0' })
    .getByRole('button', { name: 'Open' })
    .click();
  await expect(page.getByTestId('next-step')).toBeVisible();
  const controls = page.getByTestId('test-controls');

  await nextCardsButton(page).click({ force: true });

  await expect(nextCardsButton(page)).toBeDisabled();
  await expect(page.getByTestId('next-cards-hint')).toHaveText('Production build: this table has no next-card queue');
  await expect(nextCardsPopover(page)).toHaveCount(0);
  await expect(controls.getByRole('button', { name: '+10 s', exact: true })).toBeEnabled();
  await expect(controls.getByRole('button', { name: '+60 s', exact: true })).toBeEnabled();

  await controls.getByRole('button', { name: '+10 s', exact: true }).click();

  await expect(page.getByTestId('time-offset')).toHaveText('10');
});
