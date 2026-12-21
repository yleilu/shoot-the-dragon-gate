import { expect, test } from './support/test';

test('blockMs=-1 stops the start', async ({ page }) => {
  await page.goto('/?blockMs=-1');

  await expect(page.getByText(/^⚠ The simulated chain did not start\. BlockIntervalInvalid: .+\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('blockMs=0 starts the console', async ({ page }) => {
  await page.goto('/?blockMs=0');

  await expect(page.getByTestId('status-bar')).toBeVisible();
});
