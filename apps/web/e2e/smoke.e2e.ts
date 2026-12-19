import { expect, test } from './support/test';

test('demo#2 the console loads with the network blocked', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: "Dragon's Gate console" })).toBeVisible();
});

test('the network fixture fails a test that loads an external URL', async ({ page }) => {
  test.fail();
  await page.goto('/');

  const outcome = await page.evaluate(() => fetch('https://example.com').catch(() => 'blocked'));

  expect(outcome).toBe('blocked');
});
