import type { Page } from '@playwright/test';
import type { LoggedMessage } from '../src/chain/simulated/chain';
import { messageLog, tick } from './support/console';
import { cardButton, onTurnCard } from './support/scenarios';
import { deposit, openTestTable, rowAction, seatTwo } from './support/table';
import { expect, test } from './support/test';

const timeouts = async (page: Page): Promise<readonly LoggedMessage[]> =>
  (await messageLog(page)).filter(({ op }) => op === 'Timeout');

/** Moves the fake clock to the turn deadline and waits for the one confirmed Timeout of that turn. */
const timeOut = async (page: Page, seconds: number, count: number): Promise<void> => {
  await tick(page, seconds);
  await expect.poll(async () => (await timeouts(page)).length).toBe(count);
  await expect(page.getByTestId('timeout-overlay')).toContainText('has timed out');
};

const overlayButton = (page: Page): ReturnType<Page['getByRole']> =>
  page.getByTestId('timeout-overlay').getByRole('button', { name: 'Timed out, next round' });

test('demo#4 round#1 adjacent gates show one button and wait for the click', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 4, 5, 1, 22] });
  const card = onTurnCard(page);

  await cardButton(page, 'Shoot').click();

  await expect(card.getByRole('button', { name: 'No move, next round' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Pass' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Shoot' })).toHaveCount(0);
  await expect(page.getByTestId('bet-amount')).toHaveCount(0);
  await expect(page.getByTestId('next-step')).toContainText('Click "No move, next round" to go to it.');
  const sent = (await messageLog(page)).length;

  await card.getByRole('button', { name: 'No move, next round' }).click();

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', '22');
  expect(await messageLog(page)).toHaveLength(sent);
});

test('demo#4 round#1 adjacent gates in a row wait for one click each, in round order', async ({ page }) => {
  await openTestTable(page);
  // Bob: 3♠ 9♠ hit 10♠. Alice: 5♠ 6♠, adjacent. Bob: 7♠ 8♠, adjacent. Alice: 2♠ 10♥.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 4, 5, 6, 7, 1, 22] });
  const nextRound = onTurnCard(page).getByRole('button', { name: 'No move, next round' });

  await cardButton(page, 'Shoot').click();

  await expect(page.getByTestId('notice-gate-1')).toHaveAttribute('data-value', '4');
  await nextRound.click();
  await expect(page.getByTestId('notice-gate-1')).toHaveAttribute('data-value', '6');
  await expect(page.getByTestId('turn-player')).toHaveCount(0);
  await nextRound.click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', '22');
});

test('demo#2 round#6 the maintainer sends the Timeout at the deadline', async ({ page }) => {
  await openTestTable(page);
  const statusBar = page.getByTestId('status-bar');
  await expect(statusBar.getByTestId('timeout-state')).toHaveText('no turn');
  await expect(statusBar.getByTestId('last-timeout')).toHaveText('none');
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });
  await expect(statusBar.getByTestId('timeout-state')).toHaveText('Timeout due at 12:00:30');

  await tick(page, 29);

  expect(await timeouts(page)).toHaveLength(0);
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);

  await tick(page, 1);
  if ((await timeouts(page)).length === 0) {
    await tick(page, 1);
  }

  await expect.poll(async () => (await timeouts(page)).length).toBe(1);
  const [timeout] = await timeouts(page);
  if (timeout === undefined) {
    throw new Error('The message log holds no Timeout');
  }
  expect(typeof timeout.roundId).toBe('bigint');
  expect(timeout.ok).toBe(true);
  const round = String(timeout.roundId);
  await expect(page.locator('[data-testid="history-entry"][data-outcome="timeout"]')).toHaveAttribute(
    'data-round-id',
    round,
  );
  await expect(statusBar.getByTestId('last-timeout')).toHaveText(`confirmed · round ${round}`);
  await expect(statusBar.getByTestId('last-timeout')).toHaveAttribute('data-round-id', round);
  await expect(statusBar.getByTestId('timeout-state')).toHaveText('Timeout due at 12:01:00');
  await expect(page.getByTestId('seat-ring').locator('[data-testid^="ring-seat-"]').first()).toHaveAttribute(
    'data-testid',
    'ring-seat-Bob',
  );
});

test('demo#2 the Timeout overlay covers the card with no button, then shows the timed-out player and the button', async ({
  page,
}) => {
  await openTestTable(page, { maintainerTon: '0.05' });
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });
  const overlay = page.getByTestId('timeout-overlay');

  await tick(page, 31);

  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole('button')).toHaveCount(0);
  expect(await timeouts(page)).toHaveLength(0);

  await page.getByTestId('status-bar').getByRole('button', { name: 'Faucet +10 TON' }).click();

  await expect(overlay).toContainText('Bob has timed out');
  await expect(overlay).not.toContainText('Next on turn');
  await expect(overlayButton(page)).toBeVisible();
  await expect(page.getByTestId('next-step')).toHaveText(
    /^Alice's turn runs · \d+ s left\. Click "Timed out, next round" to go to it\.$/,
  );
  const sent = (await messageLog(page)).length;

  await overlayButton(page).click();

  await expect(overlay).toHaveCount(0);
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  expect(await messageLog(page)).toHaveLength(sent);
});

test('demo#2 the Timeout overlay names the player of the adjacent-gates round that waits after the Timeout', async ({
  page,
}) => {
  await openTestTable(page);
  // Bob: 3♠ 9♠, times out. Alice: 5♠ 6♠, adjacent. Bob: 2♠ 10♠. The chain has Bob on turn.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 4, 5, 1, 9] });
  const overlay = page.getByTestId('timeout-overlay');

  await timeOut(page, 30, 1);

  await expect(overlay).toContainText('Bob has timed out');
  await expect(overlay).not.toContainText('Next on turn');
  await overlayButton(page).click();
  await expect(page.getByTestId('notice-gate-1')).toHaveAttribute('data-value', '4');
  await onTurnCard(page).getByRole('button', { name: 'No move, next round' }).click();
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', '1');
});

test('demo#2 round#6 a second Timeout in a row shows that the player leaves the seat', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9, 3, 10, 15, 21, 4, 11] });
  await deposit(page, 'Carol', '50');
  await rowAction(page, 'Carol', 'Join');
  await expect(page.getByTestId('seated-row-Carol')).toBeVisible();

  await timeOut(page, 30, 1);
  await expect(page.getByTestId('timeout-overlay')).not.toContainText('leaves the seat');
  await overlayButton(page).click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Carol');
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', '15');
  await timeOut(page, 30, 2);

  await expect(page.getByTestId('timeout-overlay')).toContainText('Bob leaves the seat');

  await overlayButton(page).click();

  await expect(page.getByTestId('bench-row-Bob')).toBeVisible();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
});

const expectNoPrediction = async (page: Page): Promise<void> => {
  await expect(page.locator('[data-testid^="pending-"]')).toHaveCount(0);
  await expect(page.getByTestId('rollback-line')).toHaveCount(0);
  await expect(page.getByTestId('history-rollback')).toHaveCount(0);
};

test('architecture#12 simulated mode shows no prediction', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9, 3, 10, 15, 21] });
  await deposit(page, 'Carol', '50');
  await rowAction(page, 'Carol', 'Join');
  await expect(page.getByTestId('seated-row-Carol')).toBeVisible();
  await expectNoPrediction(page);

  await timeOut(page, 30, 1);
  await expectNoPrediction(page);

  await overlayButton(page).click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Carol');
  await expectNoPrediction(page);

  await rowAction(page, 'Carol', 'Leave');
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
  await expectNoPrediction(page);
});
