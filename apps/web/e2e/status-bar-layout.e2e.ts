import type { Page } from '@playwright/test';
import { openConsole } from './support/console';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Status bar*: one line high at 1280 px, with the longest values that it can show.
const VIEWPORT = { width: 1280, height: 720 };
const LONGEST_TON = '9999.999';
const LONGEST_COUNT = '999';
const LONGEST_LAST_TIMEOUT = 'confirmed · round 9999';

interface BarRows {
  readonly barHeight: number;
  readonly lineHeight: number;
  readonly wrapped: readonly string[];
}

/** Gives the height of the bar and each item of the bar that is not in the row of the first item. */
const barRows = (page: Page): Promise<BarRows> =>
  page.getByTestId('status-bar').evaluate((bar) => {
    const items = [...bar.children].filter((item) => item.getBoundingClientRect().width > 0);
    const [first] = items;
    const top = first === undefined ? 0 : first.getBoundingClientRect().top;
    const bottom = first === undefined ? 0 : first.getBoundingClientRect().bottom;
    const wrapped = items
      .filter((item) => {
        const box = item.getBoundingClientRect();
        // An item in the same row overlaps the row of the first item.
        return box.bottom <= top || box.top >= bottom;
      })
      .map((item) => item.textContent ?? '');

    return { barHeight: bar.getBoundingClientRect().height, lineHeight: bar.clientHeight, wrapped };
  });

const expectOneRow = async (page: Page): Promise<void> => {
  const rows = await barRows(page);
  expect(rows.wrapped).toEqual([]);
  // The bar is one line high: 44 px with the top border.
  expect(rows.barHeight).toBeLessThanOrEqual(45);
};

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

test.use({ viewport: VIEWPORT });

test('demo#1 at 1280 x 720 the lobby status bar keeps each item in one row with the longest values', async ({ page }) => {
  await openConsole(page, { maintainerTon: LONGEST_TON });
  await expect(page.getByTestId('maintainer-ton')).toHaveText(LONGEST_TON);
  await injectLongestValues(page);

  await expectOneRow(page);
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
  expect(await controlsUnderBar(page)).toEqual([]);
});

test('demo#1 a value above its bound shortens, its hint shows the full value, and the bar stays one row', async ({ page }) => {
  await openConsole(page, { maintainerTon: '99999.999' });
  const ton = page.getByTestId('maintainer-ton');

  await expect(ton).toHaveText('99999.999');
  await expect(ton).toHaveAttribute('title', '99999.999');
  expect(await ton.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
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
