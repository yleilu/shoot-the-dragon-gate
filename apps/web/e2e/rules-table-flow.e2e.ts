import type { Locator, Page } from '@playwright/test';
import { openConsole } from './support/console';
import { CENTS, expectMoney, tableBalance } from './support/money';
import type { Money } from './support/money';
import { cardButton, cardShoot } from './support/scenarios';
import { deposit, openTestTable, rowAction, seatTwo } from './support/table';
import { expect, test } from './support/test';

// Card value v is rank v % 13 (A = 0) of suit floor(v / 13): ♠, ♥, ♦, ♣. Each queue holds each card
// that its test draws, in draw order (principle 5). A test with fewer seated players than the
// minimum players starts no turn and draws no card, so it sets no queue.

/** The history entry of the round with the id `roundId`. */
const entry = (page: Page, roundId: number): Locator =>
  page.locator(`[data-testid="history-entry"][data-round-id="${roundId}"]`);

const expectGates = async (page: Page, gate1: number, gate2: number): Promise<void> => {
  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', String(gate1));
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', String(gate2));
};

const passAs = async (page: Page, player: string, next: string): Promise<void> => {
  await expect(page.getByTestId('turn-player')).toHaveText(player);
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText(next);
};

/**
 * Checks the table balances of Alice and Bob, the pot and the table balance of each other player.
 * The money equation covers each player: all table balances plus the pot equal `deposits`.
 */
const expectTableMoney = async (
  page: Page,
  money: Money,
  others: Readonly<Record<string, number>>,
  deposits: number,
): Promise<void> => {
  const entries = Object.entries(others);
  await Promise.all(entries.map(([name, cents]) => expect.poll(() => tableBalance(page, name)).toBe(cents)));
  const othersTotal = entries.reduce((sum, [, cents]) => sum + cents, 0);
  await expectMoney(page, money, deposits - othersTotal);
};

const joinThree = async (page: Page, queue: readonly number[], carolDeposit = '50'): Promise<void> => {
  await openTestTable(page);
  await deposit(page, 'Carol', carolDeposit);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue });
  await rowAction(page, 'Carol', 'Join');
  await expect(page.getByTestId('seated-row-Carol')).toBeVisible();
};

/** Clicks the − or + button of the stepper `label` in the open form until it shows `value`. */
const setStepper = async (page: Page, label: string, value: number): Promise<void> => {
  const stepper = page.getByTestId('open-form').getByRole('group', { name: label });
  const shown = stepper.getByRole('status');
  const current = Number(await shown.textContent());
  const button = stepper.getByRole('button', { name: value < current ? 'Decrease' : 'Increase' });
  const clicks = Array.from({ length: Math.abs(value - current) });

  await clicks.reduce<Promise<void>>(async (previous) => {
    await previous;
    await button.click();
  }, Promise.resolve());
  await expect(shown).toHaveText(String(value));
};

const openTable = (page: Page): Promise<void> =>
  page.getByTestId('open-form').getByRole('button', { name: 'Open table' }).click();

test('table-flow#1 the contract keeps the seats through Join and Leave', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Alice', '50');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('seated-row-Alice')).toBeVisible();
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');

  await rowAction(page, 'Alice', 'Join');
  await rowAction(page, 'Carol', 'Leave');

  await expect(page.getByTestId('row-result-Alice')).toHaveText('1200 AlreadySeated');
  await expect(page.getByTestId('row-result-Carol')).toHaveText('1201 NotSeated');
  await expect(page.locator('[data-testid^="seated-row-"]')).toHaveCount(1);
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
  // One seated player is fewer than the minimum players, so no turn starts.
  await expect(page.getByTestId('turn-player')).toHaveCount(0);
});

test('table-flow#2 each seated player pays one blind for each pot at the first turn', async ({ page }) => {
  // Bob 3♠ 9♠, Alice 2♠ 10♠, Carol 4♠ J♠, Bob 3♥ 9♥.
  await joinThree(page, [2, 8, 1, 9, 3, 10, 15, 21]);
  // Carol joins during the pot and pays nothing at Join.
  await expectTableMoney(page, { Alice: 50 * CENTS, Bob: 49 * CENTS, pot: CENTS }, { Carol: 50 * CENTS }, 150 * CENTS);

  await passAs(page, 'Bob', 'Alice');
  await passAs(page, 'Alice', 'Carol');
  await passAs(page, 'Carol', 'Bob');

  // Bob's second turn in the pot charges no blind.
  await expectGates(page, 15, 21);
  await expect(page.getByTestId('pot-paid')).toHaveText('3 / 3');
  await expectTableMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 3 * CENTS }, { Carol: 49 * CENTS }, 150 * CENTS);
});

test('table-flow#3 a pot that falls below seats × blind ends and a new pot starts', async ({ page }) => {
  await openTestTable(page);
  // Bob 3♠ 9♠ and hit 5♠, then Alice 2♠ 10♠.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 4, 1, 9] });
  await expect(page.getByTestId('pot-number')).toHaveText('1');
  await expect(page.getByTestId('pot-size')).toHaveText('1.00');

  // Bob shoots 1 at a pot of 1.00 and wins. The pot is 0.00 and Alice owes her blind: 0 + 1 < 2 × 1.
  await cardShoot(page);

  await expect(entry(page, 1)).toHaveAttribute('data-outcome', 'win');
  await expect(entry(page, 1)).toHaveAttribute('data-hit-card', '4');
  await expect(page.getByTestId('pot-number')).toHaveText('2');
  // Alice's turn pays her blind into the new pot.
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectGates(page, 1, 9);
  await expect(page.getByTestId('pot-paid')).toHaveText('1 / 2');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 50 * CENTS, pot: CENTS }, 100 * CENTS);
});

test('table-flow#4 a Leave of the player on turn is a Pass, then a Leave', async ({ page }) => {
  // Bob 3♠ 9♠, then Alice 2♠ 10♠.
  await joinThree(page, [2, 8, 1, 9]);
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');

  await rowAction(page, 'Bob', 'Leave');

  await expect(page.getByTestId('row-result-Bob')).toHaveText('ok');
  await expect(entry(page, 1)).toHaveAttribute('data-outcome', 'leave');
  await expect(entry(page, 1)).toHaveAttribute('data-player', 'Bob');
  await expect(entry(page, 1)).toHaveAttribute('data-amount', '0.00');
  await expect(page.getByTestId('bench-row-Bob')).toBeVisible();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectGates(page, 1, 9);
  // Bob's blind stays in the pot, the Leave moves no money, and Alice pays her blind at her turn.
  await expect(page.getByTestId('pot-number')).toHaveText('1');
  await expectTableMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, { Carol: 50 * CENTS }, 150 * CENTS);
});

test('table-flow#5 the pot stays when the last player leaves', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Carol', '50');
  await deposit(page, 'Dave', '50');
  // Bob 3♠ 9♠, then Carol 2♠ 10♠.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });
  await rowAction(page, 'Bob', 'Leave');
  // One seated player starts no turn.
  await expect(page.getByTestId('turn-player')).toHaveCount(0);

  await rowAction(page, 'Alice', 'Leave');

  await expect(page.locator('[data-testid^="seated-row-"]')).toHaveCount(0);
  await expect(page.getByTestId('pot-size')).toHaveText('1.00');
  await expect(page.getByTestId('pot-number')).toHaveText('1');

  await rowAction(page, 'Carol', 'Join');
  await rowAction(page, 'Dave', 'Join');

  await expect(page.getByTestId('turn-player')).toHaveText('Carol');
  await expectGates(page, 1, 9);
  await expect(page.getByTestId('pot-number')).toHaveText('1');
  await expectTableMoney(
    page,
    { Alice: 50 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS },
    { Carol: 49 * CENTS, Dave: 50 * CENTS },
    200 * CENTS,
  );
});

test('table-flow#6 a short turn skips, and a second short turn removes the seat', async ({ page }) => {
  // Bob 3♠ 9♠, Alice 2♠ 10♠, Bob 4♠ J♠, Alice 3♥ 9♥, Bob 4♥ J♥. Carol draws no card.
  await joinThree(page, [2, 8, 1, 9, 3, 10, 15, 21, 16, 23], '0.50');
  await passAs(page, 'Bob', 'Alice');

  // Alice passes, and Carol's short turn is skipped: no gates, no blind, no history entry.
  await passAs(page, 'Alice', 'Bob');

  await expectGates(page, 3, 10);
  await expect(page.getByTestId('seated-row-Carol')).toBeVisible();
  await expect(page.getByTestId('history-entry')).toHaveCount(2);
  await expect(page.locator('[data-testid="history-entry"][data-player="Carol"]')).toHaveCount(0);
  await expectTableMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, { Carol: 50 }, 10_050);

  await passAs(page, 'Bob', 'Alice');
  await expectGates(page, 15, 21);
  await passAs(page, 'Alice', 'Bob');

  // Carol's second short turn removes her seat.
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
  await expect(page.getByTestId('seated-row-Carol')).toHaveCount(0);
  await expectGates(page, 16, 23);
  await expectTableMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, { Carol: 50 }, 10_050);
});

test('table-flow#7 the opener sets the minimum players and the maximum seats', async ({ page }) => {
  await openConsole(page);
  const result = page.getByTestId('open-result');

  await setStepper(page, 'Min players', 1);
  await openTable(page);
  await expect(result).toContainText('1001 MinPlayers');

  await setStepper(page, 'Min players', 2);
  await setStepper(page, 'Max seats', 11);
  await openTable(page);
  await expect(result).toContainText('1002 MaxSeats');

  await setStepper(page, 'Max seats', 10);
  await openTable(page);

  await expect(result).toHaveText('Table #0 is open');
  await expect(page.getByTestId('open-log').locator('[data-query-id]')).toHaveCount(3);
});
