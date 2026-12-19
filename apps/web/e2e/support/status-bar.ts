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
