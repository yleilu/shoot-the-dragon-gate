import { expect, type Page } from '@playwright/test';

/** The number of cents in one DGS. */
export const CENTS = 100;

/** Reads a DGS text such as "49.00" as whole cents. */
const cents = (text: string | null): number => Math.round(Number(text ?? 'NaN') * CENTS);

/** Reads the table balance of the player `name` in cents. */
export const tableBalance = async (page: Page, name: string): Promise<number> =>
  cents((await page.getByTestId(`table-balance-${name}`).textContent())?.replace('balance', '').trim() ?? null);

/** The expected table balances of Alice and Bob and the expected pot, in cents. */
export interface Money {
  readonly Alice: number;
  readonly Bob: number;
  readonly pot: number;
}

/**
 * Checks the table balances and the pot against the expected values, and checks that the table
 * balances plus the pot equal `total`: the deposits less the withdrawn amount (the money equation).
 */
export const expectMoney = async (page: Page, expected: Money, total: number): Promise<void> => {
  await expect.poll(() => tableBalance(page, 'Alice')).toBe(expected.Alice);
  await expect.poll(() => tableBalance(page, 'Bob')).toBe(expected.Bob);
  const pot = cents(await page.getByTestId('pot-size').textContent());
  expect(pot).toBe(expected.pot);
  expect((await tableBalance(page, 'Alice')) + (await tableBalance(page, 'Bob')) + pot).toBe(total);
};
