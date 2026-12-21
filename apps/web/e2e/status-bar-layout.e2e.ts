import type { Page } from '@playwright/test';
import { consoleMessage, stateMessage, TABLE_A } from '../src/chain/testnet/fake-messages';
import { openConsole } from './support/console';
import { installFakeBackend, openTestnetConsole } from './support/fake-backend';
import { clippedItems, expectOneRow } from './support/status-bar';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Status bar*: one line high at 1280 px, with the longest values that it can show.
const VIEWPORT = { width: 1280, height: 720 };
const LONGEST_TON = '9999.999';
const LONGEST_COUNT = '999';
const LONGEST_LAST_TIMEOUT = 'confirmed · round 9999';

/**
 * Puts the longest values in the elements of the values that the test cannot reach in a short run:
 * a last Timeout with a round id of 4 digits and a Timeout count of 3 digits. The clock is paused,
 * so React renders no new text over them.
 */
const injectLongestValues = (page: Page): Promise<void> =>
  page.evaluate(
    ([count, lastTimeout]) => {
      const set = (testId: string, text: string): void => {
        const element = document.querySelector(`[data-testid="${testId}"]`);
        if (element !== null) {
          element.textContent = text;
        }
      };
      set('maintainer-sent', count);
      set('last-timeout', lastTimeout);
    },
    [LONGEST_COUNT, LONGEST_LAST_TIMEOUT] as const,
  );

/**
 * Scrolls each control of the page into view at the bottom of the viewport. Gives the controls that
 * are under the status bar after the scroll.
 */
const controlsUnderBar = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => {
    const bar = document.querySelector('[data-testid="status-bar"]');
    if (bar === null) {
      return ['no status bar'];
    }
    const controls = [...document.querySelectorAll('button, input, select, textarea, a[href], [role="combobox"]')].filter(
      (control) => !bar.contains(control) && control.getBoundingClientRect().height > 0,
    );

    return controls.flatMap((control) => {
      control.scrollIntoView({ block: 'end' });
      const barTop = bar.getBoundingClientRect().top;
      const box = control.getBoundingClientRect();

      return box.bottom > barTop + 0.5 ? [`${control.tagName} "${control.textContent ?? ''}" ${box.bottom} > ${barTop}`] : [];
    });
  });

/**
 * Puts the chain name of the local demo (`local sandbox`) in front of the bar and removes the faucet button, as the bar of the local demo renders it. The
 * test build has no local demo, so the items are copies of the Label, the value and the Divider of the bar.
 */
const injectChainName = (page: Page): Promise<void> =>
  page.getByTestId('status-bar').evaluate((bar) => {
    const [label, value] = [...bar.children];
    const divider = bar.querySelector('[data-orientation="vertical"]');
    if (label === undefined || value === undefined || divider === null) {
      throw new Error('The bar has no label, value or divider to copy.');
    }
    const name = value.cloneNode(true) as HTMLElement;
    name.removeAttribute('data-testid');
    name.textContent = 'local sandbox';
    const nameLabel = label.cloneNode(true) as HTMLElement;
    nameLabel.textContent = 'Chain';
    const nameDivider = divider.cloneNode(true) as HTMLElement;
    nameDivider.classList.remove('ml-auto');
    bar.prepend(nameLabel, name, nameDivider);
    // The local demo has no test controls, so its bar has no faucet button (testControls is null in testnet mode).
    bar.querySelectorAll('button').forEach((button) => button.remove());
  });

test.use({ viewport: VIEWPORT });

test('demo#1 at 1280 x 720 the lobby status bar keeps each item in one row with the longest values', async ({ page }) => {
  await openConsole(page, { maintainerTon: LONGEST_TON });
  await expect(page.getByTestId('maintainer-ton')).toHaveText(LONGEST_TON);
  await injectLongestValues(page);

  await expectOneRow(page);
  expect(await clippedItems(page)).toEqual([]);
  expect(await controlsUnderBar(page)).toEqual([]);
});

test('demo#1 at 1280 x 720 the table status bar keeps each item in one row with the longest values', async ({ page }) => {
  await openTestTable(page, { maintainerTon: LONGEST_TON });
  await deposit(page, 'Alice', '50');
  await deposit(page, 'Bob', '50');
  await rowAction(page, 'Alice', 'Join');
  await rowAction(page, 'Bob', 'Join');
  await expect(page.getByTestId('timeout-state')).toHaveText(/^Timeout due at \d\d:\d\d:\d\d$/);
  await injectLongestValues(page);

  await expectOneRow(page);
  expect(await clippedItems(page)).toEqual([]);
  expect(await controlsUnderBar(page)).toEqual([]);
});

test('demo#1 a value above its bound shortens, its hint shows the full value, and the bar stays one row', async ({ page }) => {
  await openConsole(page, { maintainerTon: '99999.999' });
  const ton = page.getByTestId('maintainer-ton');

  await expect(ton).toHaveText('99999.999');
  await expect(ton).toHaveAttribute('title', '99999.999');
  expect(await clippedItems(page)).toEqual([expect.stringMatching(/^maintainer-ton /)]);
  await expectOneRow(page);
});

test('demo#1 the status bar shows the maintainer address short, with the full address as hint', async ({ page }) => {
  await openConsole(page);
  const address = page.getByTestId('maintainer-address');

  await expect(address).toHaveText(/^0:[0-9a-f]{4}…[0-9a-f]{4}$/);
  await expect(address).toHaveAttribute('title', /^0:[0-9a-f]{64}$/);
});

test('demo#1 the page has an end space and a scroll padding of at least the bar height', async ({ page }) => {
  await openConsole(page);
  const barHeight = await page.getByTestId('status-bar').evaluate((bar) => bar.getBoundingClientRect().height);

  const padding = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom));
  const endSpace = await page.locator('main').evaluate((main) => Number.parseFloat(getComputedStyle(main).paddingBottom));

  expect(padding).toBeGreaterThanOrEqual(barHeight - 1);
  expect(endSpace).toBeGreaterThanOrEqual(barHeight);
});

test('demo#1 at 1280 x 720 the table status bar keeps one row with the table and the console channel both offline', async ({ page }) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [
      consoleMessage({ tables: [TABLE_A], wallets: addresses.map((address) => ({ address, seqno: 0, ton: '1000000000', dgs: '1000000000' })) }),
    ],
    tables: { [TABLE_A]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);
  await expect(page.getByTestId('table-channel')).toHaveText('table live');
  await expect(page.getByTestId('console-channel')).toHaveText('backend live');

  await backend.closeTable(TABLE_A, 1006);
  await backend.closeConsole(1006);

  await expect(page.getByTestId('table-channel')).toHaveText('⚠ table offline · last update 12:00:00');
  await expect(page.getByTestId('console-channel')).toHaveText('⚠ backend offline · last update 12:00:00');
  await expectOneRow(page);
  // The channel items shorten to fit (rule 4), and their hints show the full text.
  await expect(page.getByTestId('table-channel')).toHaveAttribute('title', '⚠ table offline · last update 12:00:00');
  await expect(page.getByTestId('console-channel')).toHaveAttribute('title', '⚠ backend offline · last update 12:00:00');
});

test('demo#1 at 1280 x 720 the chain name of the local demo keeps the table status bar in one row with the longest values', async ({ page }) => {
  await openTestTable(page, { maintainerTon: LONGEST_TON });
  await deposit(page, 'Alice', '50');
  await deposit(page, 'Bob', '50');
  await rowAction(page, 'Alice', 'Join');
  await rowAction(page, 'Bob', 'Join');
  await expect(page.getByTestId('timeout-state')).toHaveText(/^Timeout due at \d\d:\d\d:\d\d$/);
  await injectLongestValues(page);
  await injectChainName(page);

  await expectOneRow(page);
  // Rule 1 holds, and each bounded value shows in full (rule 2). Only the offset text, with its hint, gives room (rule 4).
  expect((await clippedItems(page)).filter((item) => !item.startsWith('item "offset +'))).toEqual([]);
});
