import { START_TIME, chainTime, openConsole, tick } from './support/console';
import { expect, test } from './support/test';

const START_SECONDS = START_TIME.getTime() / 1e3;

test('demo#2 the simulated chain starts in the browser with the network blocked', async ({ page }) => {
  await openConsole(page);

  await expect(page.getByTestId('maintainer-address')).not.toBeEmpty();
  expect(await chainTime(page)).toBe(START_SECONDS);
  expect(await chainTime(page)).toBe(START_SECONDS);

  await tick(page, 2);

  await expect.poll(() => chainTime(page)).toBe(START_SECONDS + 2);
});

test('the network fixture fails a test that loads an external URL', async ({ page }) => {
  test.fail();
  await page.goto('/?blockMs=0');

  const outcome = await page.evaluate(() => fetch('https://example.com').catch(() => 'blocked'));

  expect(outcome).toBe('blocked');
});

test('start view: the page shows the mode and the start line with the console script blocked', async ({ page }) => {
  await page.route('**/*.js', (route) => route.abort());
  await page.goto('/?blockMs=0');

  await expect(page.getByText('Starting the simulated chain…')).toBeVisible();
  await expect(page.getByText('simulated chain · offline')).toBeVisible();

  await page.goto('/?mode=testnet');

  await expect(page.getByText('Connecting to the backend…')).toBeVisible();
  await expect(page.getByText('TON testnet')).toBeVisible();
});

test('start failure: the page shows the error and a Reload button', async ({ page }) => {
  await page.goto('/?startFail=1&blockMs=0');

  await expect(page.getByText(/^⚠ The simulated chain did not start\. Error: .+\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page.getByTestId('status-bar')).toHaveCount(0);
});
