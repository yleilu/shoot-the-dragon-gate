import type { Locator, Page } from '@playwright/test';
import type { LoggedMessage } from '../src/chain/simulated/chain';
import { messageLog, tick } from './support/console';
import { CENTS, expectMoney } from './support/money';
import { cardButton, cardShoot, lowerBetTo, onTurnCard, raiseBetTo } from './support/scenarios';
import { deposit, openTestTable, rowAction, seatTwo } from './support/table';
import { expect, test } from './support/test';

// Card value v is rank v % 13 (A = 0) of suit floor(v / 13): ♠, ♥, ♦, ♣. Each queue holds each card
// that its test draws, in draw order (principle 5). Bob joins first, so Bob plays round 1, Alice
// round 2, and so on. A round id is 0 after the deploy and goes up by 1 at each round start.

// Alice and Bob each deposit 50.
const DEPOSITS = 100 * CENTS;

// The turn time of the test table is 30 s. One second more expires the turn.
const PAST_DEADLINE_SECONDS = 31;

/** The history entry of the round with the id `roundId`. */
const entry = (page: Page, roundId: number): Locator =>
  page.locator(`[data-testid="history-entry"][data-round-id="${roundId}"]`);

const expectEntry = async (page: Page, roundId: number, outcome: string, amount: string): Promise<void> => {
  await expect(entry(page, roundId)).toHaveAttribute('data-outcome', outcome);
  await expect(entry(page, roundId)).toHaveAttribute('data-amount', amount);
};

const expectGates = async (page: Page, gate1: number, gate2: number): Promise<void> => {
  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', String(gate1));
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', String(gate2));
};

const passAs = async (page: Page, player: string, next: string): Promise<void> => {
  await expect(page.getByTestId('turn-player')).toHaveText(player);
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText(next);
};

const chooseSide = async (page: Page, side: 'High' | 'Low'): Promise<void> => {
  const radio = onTurnCard(page).getByRole('radio', { name: side });
  await radio.click();
  await expect(radio).toBeChecked();
};

const messages = async (page: Page, op: string): Promise<readonly LoggedMessage[]> =>
  (await messageLog(page)).filter((message) => message.op === op);

const timeoutOverlay = (page: Page): Locator => page.getByTestId('timeout-overlay');

const timedOutButton = (page: Page): Locator =>
  timeoutOverlay(page).getByRole('button', { name: 'Timed out, next round' });

test('round#1 adjacent gates end the round with no move', async ({ page }) => {
  await openTestTable(page);
  // Bob 3♠ 9♠, Alice 5♠ 6♠, Bob 2♠ 10♠.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 4, 5, 1, 9] });

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await cardButton(page, 'Pass').click();

  await expectEntry(page, 2, 'adjacent', '0.00');
  await expect(entry(page, 2)).toHaveAttribute('data-player', 'Alice');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, DEPOSITS);
  const nextRound = onTurnCard(page).getByRole('button', { name: 'No move, next round' });
  await expect(nextRound).toBeVisible();

  await nextRound.click();

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectGates(page, 1, 9);
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, DEPOSITS);
});

test('round#2 a hit between the gates wins 1×, outside loses 1×, on a post loses 2×', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, {
    first: 'Bob',
    second: 'Alice',
    queue: [2, 8, 4, 1, 9, 15, 21, 14, 3, 10, 28, 34, 47, 6, 12],
  });

  // Bob shoots 1 on 3♠ 9♠ and hits 5♠, between the gates. The pot ends, and a new pot starts.
  await expect(page.getByTestId('bet-amount')).toHaveText('1.00');
  await cardShoot(page);
  await expectEntry(page, 1, 'win', '+1.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 50 * CENTS, pot: CENTS }, DEPOSITS);

  await passAs(page, 'Alice', 'Bob');

  // Bob shoots 1 on 3♥ 9♥ and hits 2♥, outside the gates.
  await expectGates(page, 15, 21);
  await cardShoot(page);
  await expectEntry(page, 3, 'lose', '-1.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 48 * CENTS, pot: 3 * CENTS }, DEPOSITS);

  await passAs(page, 'Alice', 'Bob');

  // Bob shoots 1 on 3♦ 9♦ and hits 9♣, on a post.
  await expectGates(page, 28, 34);
  await cardShoot(page);
  await expectEntry(page, 5, 'post', '-2.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 46 * CENTS, pot: 5 * CENTS }, DEPOSITS);
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectGates(page, 6, 12);
});

test('round#3 equal gates: a correct choice wins 1×, a wrong one loses 1×, the same rank loses 3×', async ({
  page,
}) => {
  await openTestTable(page);
  await seatTwo(page, {
    first: 'Bob',
    second: 'Alice',
    queue: [5, 18, 7, 1, 10, 3, 16, 20, 2, 11, 9, 22, 35, 4, 12],
  });

  // Bob chooses High on 6♠ 6♥ and hits 8♠. The pot ends, and a new pot starts.
  await chooseSide(page, 'High');
  await cardShoot(page);
  await expectEntry(page, 1, 'win', '+1.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 50 * CENTS, pot: CENTS }, DEPOSITS);

  await passAs(page, 'Alice', 'Bob');

  // Bob chooses Low on 4♠ 4♥ and hits 8♥.
  await expectGates(page, 3, 16);
  await chooseSide(page, 'Low');
  await cardShoot(page);
  await expectEntry(page, 3, 'lose', '-1.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 48 * CENTS, pot: 3 * CENTS }, DEPOSITS);

  await passAs(page, 'Alice', 'Bob');

  // Bob shoots on 10♠ 10♥ and hits 10♦, the same rank.
  await expectGates(page, 9, 22);
  await cardShoot(page);
  await expectEntry(page, 5, 'sameRank', '-3.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 45 * CENTS, pot: 6 * CENTS }, DEPOSITS);
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectGates(page, 4, 12);
});

test('round#4 the table refuses a bet below one blind and above the pot', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8] });
  const total = DEPOSITS + 50 * CENTS;
  await expect(page.getByTestId('readout-pot')).toHaveText('1.00');

  await lowerBetTo(page, '0.00');
  await cardShoot(page);

  await expect(page.getByTestId('card-result')).toHaveText('1400 BetBelowBlind');

  await raiseBetTo(page, '2.00');
  await cardShoot(page);

  // The balance covers 2 × 2.00, so the pot check fails first (contracts/table.md *Message checks*).
  await expect(page.getByTestId('card-result')).toHaveText('1401 BetAbovePot');
  expect((await messages(page, 'Shoot')).map(({ ok }) => ok)).toEqual([false, false]);
  await expect(page.getByTestId('history-entry')).toHaveCount(0);
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectGates(page, 2, 8);
  await expectMoney(page, { Alice: 50 * CENTS, Bob: 99 * CENTS, pot: CENTS }, total);
});

test('round#5 a Pass moves no money', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });
  await expectMoney(page, { Alice: 50 * CENTS, Bob: 49 * CENTS, pot: CENTS }, DEPOSITS);

  await passAs(page, 'Bob', 'Alice');

  await expectEntry(page, 1, 'pass', '0.00');
  // The pot holds the blind of Bob and the blind that Alice paid at her turn start.
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, DEPOSITS);
  await expectGates(page, 1, 9);
});

test('round#6 only the maintainer ends an expired turn, and the second Timeout in a row removes the seat', async ({
  page,
}) => {
  await openTestTable(page, { maintainerTon: '0.05' });
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9, 3, 10] });

  await tick(page, PAST_DEADLINE_SECONDS);
  await rowAction(page, 'Bob', 'Pass');

  await expect(page.getByTestId('row-result-Bob')).toHaveText('1302 TurnExpired');
  expect(await messages(page, 'Timeout')).toHaveLength(0);

  await page.getByTestId('status-bar').getByRole('button', { name: 'Faucet +10 TON' }).click();

  await expect.poll(async () => (await messages(page, 'Timeout')).map(({ from, ok }) => ({ from, ok }))).toEqual([
    { from: 'maintainer', ok: true },
  ]);
  await expect(timeoutOverlay(page)).toContainText('Bob has timed out');
  await expect(timeoutOverlay(page)).not.toContainText('leaves the seat');
  await expectEntry(page, 1, 'timeout', '0.00');
  await expectMoney(page, { Alice: 49 * CENTS, Bob: 49 * CENTS, pot: 2 * CENTS }, DEPOSITS);
  await timedOutButton(page).click();
  await expectGates(page, 1, 9);
  await passAs(page, 'Alice', 'Bob');
  await expectGates(page, 3, 10);

  await tick(page, PAST_DEADLINE_SECONDS);

  await expect.poll(async () => (await messages(page, 'Timeout')).length).toBe(2);
  await expect(timeoutOverlay(page)).toContainText('Bob leaves the seat');
  await timedOutButton(page).click();
  await expect(page.getByTestId('bench-row-Bob')).toBeVisible();
  await expect(page.getByTestId('seated-row-Bob')).toHaveCount(0);
  // One seated player is fewer than the minimum, so no turn starts and no card is drawn.
  await expect(page.getByTestId('turn-player')).toHaveCount(0);
  // 3 rounds and the seat removal entry of the second Timeout (demo.md *Round history*).
  await expect(page.getByTestId('history-entry')).toHaveCount(4);
  await expectEntry(page, 3, 'timeout', '0.00');
  await expect(page.getByTestId('history-entry').first()).toHaveAttribute('data-kind', 'removal');
  await expect(page.getByTestId('history-entry').first()).toHaveAttribute('data-player', 'Bob');
  await expect(page.getByTestId('removal-screen')).toHaveCount(0);
});

test('round#7 the table accepts Low on equal aces', async ({ page }) => {
  await openTestTable(page);
  // Bob A♠ A♥, hit 6♠, then Alice 2♠ 10♠.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [0, 13, 5, 1, 9] });
  await chooseSide(page, 'Low');
  await expect(page.getByTestId('bet-amount')).toHaveText('1.00');

  await cardShoot(page);

  expect((await messages(page, 'Shoot')).map(({ from, ok }) => ({ from, ok }))).toEqual([{ from: 'Bob', ok: true }]);
  await expectEntry(page, 1, 'lose', '-1.00');
  await expect(entry(page, 1)).toHaveAttribute('data-hit-card', '5');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectGates(page, 1, 9);
});
