import type { Locator, Page } from '@playwright/test';
import { tick } from './support/console';
import { openTestTable, seatTwo } from './support/table';
import { expect, test } from './support/test';

const STATUS_FIELDS = ['maintainer-address', 'maintainer-ton', 'maintainer-sent', 'maintainer-state'] as const;

const statusBar = (page: Page): Locator => page.getByTestId('status-bar');

/** Reads the four maintainer values of the status bar. */
const maintainerStatus = async (page: Page): Promise<readonly (string | null)[]> =>
  Promise.all(STATUS_FIELDS.map((field) => statusBar(page).getByTestId(field).textContent()));

test('demo#6 a maintainer with too little TON shows on the next step line and on the lobby page', async ({ page }) => {
  await openTestTable(page, { maintainerTon: '0.05' });
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });

  await tick(page, 32);

  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('too low');
  await expect(page.getByTestId('next-step')).toContainText('Faucet +10 TON');

  // The turn stays expired: the maintainer sent no Timeout, and the overlay shows the Stuck state
  // with no button (demo.md, *Acceptance criteria*).
  await tick(page, 2);
  await expect(statusBar(page).getByTestId('maintainer-sent')).toHaveText('0');
  const overlay = page.getByTestId('timeout-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText('The maintainer TON is too low');
  await expect(overlay.getByRole('button')).toHaveCount(0);

  await statusBar(page).getByRole('button', { name: 'Faucet +10 TON' }).click();

  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('ok');
  await expect(statusBar(page).getByTestId('maintainer-sent')).toHaveText('1');
  const onTable = await maintainerStatus(page);

  await page.evaluate(() => {
    window.location.hash = '#/';
  });

  await expect(page.getByTestId('next-step')).toHaveCount(0);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('ok');
  expect(await maintainerStatus(page)).toEqual(onTable);
});
