import { START_TIME, openConsole, tick } from './support/console';
import { expect, test } from './support/test';

const START_SECONDS = START_TIME.getTime() / 1e3;

const readChainTime = (page: Parameters<typeof openConsole>[0]): Promise<number> =>
  page.evaluate(() => window.__stdgSim.chainTime());

test('demo#2 the simulated chain starts in the browser with the network blocked', async ({ page }) => {
  await openConsole(page);

  await expect(page.getByTestId('maintainer-address')).not.toBeEmpty();
  expect(await readChainTime(page)).toBe(START_SECONDS);
  expect(await readChainTime(page)).toBe(START_SECONDS);

  await tick(page, 2);

  await expect.poll(() => readChainTime(page)).toBe(START_SECONDS + 2);
});

test('the network fixture fails a test that loads an external URL', async ({ page }) => {
  test.fail();
  await page.goto('/');

  const outcome = await page.evaluate(() => fetch('https://example.com').catch(() => 'blocked'));

  expect(outcome).toBe('blocked');
});
