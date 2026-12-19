import { type Page } from '@playwright/test';
import { cardButton, cardShoot } from './support/scenarios';
import { deposit, openTestTable, rowAction, withdraw } from './support/table';
import { expect, test } from './support/test';
import { setNextCards } from './support/console';

// Each card that the game draws, in draw order (principle 5). Value v is rank v % 13 of suit
// floor(v / 13): 2 = 3♠, 8 = 9♠, 4 = 5♠, 1 = 2♠, 9 = 10♠, 3 = 4♠, 10 = J♠, 12 = K♠, 15 = 3♥,
// 22 = 10♥, 16 = 4♥, 24 = Q♥.
const QUEUE = [2, 8, 4, 1, 9, 3, 10, 12, 15, 22, 16, 24];

const CENTS = 100;

/** Reads a DGS text such as "49.00" as whole cents. */
const cents = (text: string | null): number => Math.round(Number(text ?? 'NaN') * CENTS);

const tableBalance = async (page: Page, name: string): Promise<number> =>
  cents((await page.getByTestId(`table-balance-${name}`).textContent())?.replace('balance', '').trim() ?? null);

/**
 * Checks the table balances against the expected values, and checks that the table balances plus
 * the pot equal the deposits less the withdrawn amount (the money equation).
 */
const expectMoney = async (
  page: Page,
  expected: { readonly Alice: number; readonly Bob: number; readonly pot: number },
  withdrawn = 0,
): Promise<void> => {
  await expect.poll(() => tableBalance(page, 'Alice')).toBe(expected.Alice);
  await expect.poll(() => tableBalance(page, 'Bob')).toBe(expected.Bob);
  const pot = cents(await page.getByTestId('pot-size').textContent());
  expect(pot).toBe(expected.pot);
  expect((await tableBalance(page, 'Alice')) + (await tableBalance(page, 'Bob')) + pot).toBe(100 * CENTS - withdrawn);
};

const newest = (page: Page) => page.getByTestId('history-entry').first();

test('demo#2 a full game with the network blocked', async ({ page }) => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '50');
  await deposit(page, 'Bob', '50');
  expect(await setNextCards(page, table, QUEUE)).toEqual({ ok: true });

  // Bob joins, then Alice joins: Bob pays the blind of the first pot.
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 50 * CENTS, Bob: 49 * CENTS, pot: CENTS });

  // Bob shoots 1 on 3♠ 9♠ and wins with 5♠.
  await cardShoot(page);
  await expect(newest(page)).toHaveAttribute('data-outcome', 'win');
  await expect(newest(page)).toHaveAttribute('data-hit-card', '4');
  await expect(newest(page)).toHaveAttribute('data-amount', '+1.00');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 50 * CENTS, pot: CENTS });

  // Alice passes on 2♠ 10♠.
  await cardButton(page, 'Pass').click();
  await expect(newest(page)).toHaveAttribute('data-outcome', 'pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS });

  // Bob shoots 1 on 4♠ J♠ and loses to K♠.
  await cardShoot(page);
  await expect(newest(page)).toHaveAttribute('data-outcome', 'lose');
  await expect(newest(page)).toHaveAttribute('data-hit-card', '12');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 48 * CENTS, pot: 3 * CENTS });

  // Alice passes on 3♥ 10♥.
  await cardButton(page, 'Pass').click();
  await expect(newest(page)).toHaveAttribute('data-outcome', 'pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 48 * CENTS, pot: 3 * CENTS });

  // Alice leaves while Bob is on turn: the table removes the seat and ends no round, so the
  // history stays at 4 entries (table.md, *Leave from a player who is not on turn*).
  await rowAction(page, 'Alice', 'Leave');
  await expect(page.getByTestId('bench-row-Alice')).toBeVisible();
  await expect(page.getByTestId('seated-row-Alice')).toHaveCount(0);
  await expect(page.getByTestId('history-entry')).toHaveCount(4);
  await expect(newest(page)).toHaveAttribute('data-outcome', 'pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 48 * CENTS, pot: 3 * CENTS });

  // Alice withdraws her full table balance.
  await withdraw(page, 'Alice', '49');
  await expectMoney(page, { Alice: 0, Bob: 48 * CENTS, pot: 3 * CENTS }, 49 * CENTS);

  // The page keeps nothing in the browser (Review Focus 4).
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
  }));
  expect(stored).toEqual({ local: 0, session: 0, databases: 0 });
});
