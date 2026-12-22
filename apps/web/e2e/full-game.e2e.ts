import { type Page } from '@playwright/test';
import { CENTS, expectMoney } from './support/money';
import { cardButton, cardShoot } from './support/scenarios';
import { deposit, openTestTable, rowAction, withdraw } from './support/table';
import { expect, test } from './support/test';
import { setNextCards } from './support/console';
import { sendPreset, turnRanks } from './support/flow';

// Each card that the game draws, in draw order (principle 5). Value v is rank v % 13 of suit
// floor(v / 13): 2 = 3♠, 8 = 9♠, 4 = 5♠, 1 = 2♠, 9 = 10♠, 12 = K♠, 3 = 4♠, 10 = J♠, 15 = 3♥,
// 22 = 10♥. A Pass draws the two gate cards only.
const QUEUE = [2, 8, 4, 1, 9, 12, 3, 10, 15, 22];

// Alice and Bob each deposit 50.
const DEPOSITS = 100 * CENTS;

const newest = (page: Page) => page.getByTestId('history-entry').first();

const playFullGame = async (page: Page): Promise<void> => {
  const table = await openTestTable(page);
  await deposit(page, 'Alice', '50');
  await deposit(page, 'Bob', '50');
  expect(await setNextCards(page, table, QUEUE)).toEqual({ ok: true });

  // Bob joins, then Alice joins: Bob pays the blind of the first pot.
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 50 * CENTS, Bob: 49 * CENTS, pot: CENTS }, DEPOSITS);

  // Bob shoots 1 on 3♠ 9♠ and wins with 5♠.
  await cardShoot(page);
  await expect(newest(page)).toHaveAttribute('data-outcome', 'win');
  await expect(newest(page)).toHaveAttribute('data-hit-card', '4');
  await expect(newest(page)).toHaveAttribute('data-amount', '+1.00');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 50 * CENTS, pot: CENTS }, DEPOSITS);

  // Alice shoots 1 on 2♠ 10♠ and loses to K♠.
  await cardShoot(page);
  await expect(newest(page)).toHaveAttribute('data-outcome', 'lose');
  await expect(newest(page)).toHaveAttribute('data-hit-card', '12');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 48 * CENTS, Bob: 49 * CENTS, pot: 3 * CENTS }, DEPOSITS);

  // Bob passes on 4♠ J♠. Bob paid his blind at the start of the turn.
  await cardButton(page, 'Pass').click();
  await expect(newest(page)).toHaveAttribute('data-outcome', 'pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectMoney(page, { Alice: 48 * CENTS, Bob: 49 * CENTS, pot: 3 * CENTS }, DEPOSITS);

  // The queue ends with the gates of this turn. Before Alice passes on 3♥ 10♥, the Inside preset
  // sets the gates of the next round of Bob, so that they are not adjacent gates of random().
  await sendPreset(page, 'Inside');
  await cardButton(page, 'Pass').click();
  await expect(newest(page)).toHaveAttribute('data-outcome', 'pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  expect(await turnRanks(page, table)).toEqual([2, 8]);
  await expectMoney(page, { Alice: 48 * CENTS, Bob: 49 * CENTS, pot: 3 * CENTS }, DEPOSITS);

  // Alice leaves while Bob is on turn: the table removes the seat and ends no round, so the
  // history stays at 4 entries (table.md, *Leave from a player who is not on turn*).
  await rowAction(page, 'Alice', 'Leave');
  await expect(page.getByTestId('bench-row-Alice')).toBeVisible();
  await expect(page.getByTestId('seated-row-Alice')).toHaveCount(0);
  await expect(page.getByTestId('history-entry')).toHaveCount(4);
  await expect(newest(page)).toHaveAttribute('data-outcome', 'pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectMoney(page, { Alice: 48 * CENTS, Bob: 49 * CENTS, pot: 3 * CENTS }, DEPOSITS);

  // Alice withdraws her full table balance.
  await withdraw(page, 'Alice', '48');
  await expectMoney(page, { Alice: 0, Bob: 49 * CENTS, pot: 3 * CENTS }, DEPOSITS - 48 * CENTS);

  // The page keeps nothing in the browser (Review Focus 4).
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
  }));
  expect(stored).toEqual({ local: 0, session: 0, databases: 0 });
};

test('demo#2 a full game with the network blocked', async ({ page }) => {
  await playFullGame(page);
});

test('demo#1 after a full game in simulated mode localStorage holds no key', async ({ page }) => {
  await playFullGame(page);

  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
