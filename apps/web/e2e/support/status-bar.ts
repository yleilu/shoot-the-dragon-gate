import { expect, type Page } from '@playwright/test';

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

/** Checks that each item of the status bar is in one row and that the bar is one line high. */
export const expectOneRow = async (page: Page): Promise<void> => {
  const rows = await barRows(page);
  expect(rows.wrapped).toEqual([]);
  // The bar is one line high: 44 px with the top border.
  expect(rows.barHeight).toBeLessThanOrEqual(45);
};

// The values with a bound (demo.md *Status bar*, rule 2). Up to its bound, each one shows in full.
const BOUNDED_VALUES = [
  'timeout-state',
  'last-timeout',
  'maintainer-ton',
  'maintainer-sent',
  'maintainer-exit-code',
  'table-channel',
  'console-channel',
] as const;

/**
 * Gives each bounded value that does not show in full, and each item of the bar that the bar
 * clips or that shortens its text. A value does not show in full when its text is wider than its box.
 */
export const clippedItems = (page: Page): Promise<readonly string[]> =>
  page.getByTestId('status-bar').evaluate((bar, testIds) => {
    const barBox = bar.getBoundingClientRect();
    const shortValues = testIds.flatMap((testId) => {
      const value = bar.querySelector(`[data-testid="${testId}"]`);

      return value !== null && value.scrollWidth > value.clientWidth ? [`${testId} ${value.scrollWidth} > ${value.clientWidth}`] : [];
    });
    const outside = [...bar.children].flatMap((item) => {
      const box = item.getBoundingClientRect();
      // An item outside the bar, or an item that shortens its own text.
      const outsideBar = box.width > 0 && (box.left < barBox.left - 0.5 || box.right > barBox.right + 0.5);
      const clipped = outsideBar || item.scrollWidth > item.clientWidth;

      return clipped ? [`item "${item.textContent ?? ''}" ${box.left}..${box.right} outside ${barBox.left}..${barBox.right}`] : [];
    });

    return [...shortValues, ...outside];
  }, BOUNDED_VALUES);
