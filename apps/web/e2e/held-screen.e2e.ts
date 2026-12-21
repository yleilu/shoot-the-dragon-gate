import type { Page } from '@playwright/test';
import { messageLog, tick } from './support/console';
import { carolLosesHerBalance, clickScreensUntil, hasEntry, passWithPresetUntil, tableState } from './support/flow';
import { cardButton, onTurnCard } from './support/scenarios';
import { openTestTable, playerRow, seatTwo, tableOfPage } from './support/table';
import type { OpenConsoleOptions } from './support/console';
import { expect, test } from './support/test';

// demo.md *On-turn card*, **Waiting-screen frame**: each waiting screen marks itself as past.

const header = (page: Page): ReturnType<Page['getByTestId']> => page.getByTestId('waiting-header');

/** Checks the frame that each waiting screen shares: no word "turn", a dashed border, no next player. */
const expectFrame = async (page: Page): Promise<void> => {
  await expect(header(page)).not.toContainText(/turn/i);
  await expect(onTurnCard(page)).toHaveCSS('border-top-style', 'dashed');
  await expect(onTurnCard(page)).not.toContainText('Next on turn');
};

test('demo#4 demo#2 demo#7 waiting-screen header: each waiting screen marks itself as past', async ({ page }) => {
  await openTestTable(page);
  // Bob: 3♠ 9♠ hit 10♠. Alice: 5♠ 6♠, adjacent. Bob: 2♠ 10♥, times out.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 4, 5, 1, 22] });
  await expect(onTurnCard(page)).toHaveCSS('border-top-style', 'solid');

  await cardButton(page, 'Shoot').click();

  await expect(header(page)).toHaveText(/ · round \d+ · no move$/);
  await expectFrame(page);
  await expect(onTurnCard(page)).not.toContainText('already runs on the chain');
  await onTurnCard(page).getByRole('button', { name: 'No move, next round' }).click();
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');

  await tick(page, 30);

  const overlay = page.getByTestId('timeout-overlay');
  await expect(overlay).toContainText('has timed out');
  await expect(header(page)).toHaveText(/ · round \d+ · timeout$/);
  await expectFrame(page);
});

test('demo#7 waiting-screen header: the removal screen shows the name and "seat removed"', async ({ page }) => {
  const table = await carolLosesHerBalance(page);

  await passWithPresetUntil(page, table, hasEntry('removal', 'Carol'), 12);
  await clickScreensUntil(page, page.getByTestId('removal-screen'));

  await expect(header(page)).toHaveText(/^Carol · seat removed$/);
  await expectFrame(page);
});

// demo.md *Page layout*, **Turn label**, **Turn countdown**: one row shows the label, from the one countdown.

const turnLabels = (page: Page): ReturnType<Page['getByTestId']> => page.getByTestId('turn-label');

test('demo#11 demo#12 seat-row countdown: one row shows the label, and it equals the card readout', async ({ page }) => {
  await openTestTable(page, { maintainerTon: '0.05' });
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 3, 9] });
  await tick(page, 4);

  await expect(turnLabels(page)).toHaveCount(1);
  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toHaveText(/^on turn · \d+ s left$/);
  const readout = await page.getByTestId('readout-deadline').innerText();
  await expect(playerRow(page, 'Bob').getByTestId('turn-label').getByRole('timer')).toHaveText(readout);
  await expect(page.getByTestId('readout-deadline')).toHaveAttribute('role', 'timer');

  await cardButton(page, 'Pass').click();

  await expect(playerRow(page, 'Alice').getByTestId('turn-label')).toHaveText(/^on turn · \d+ s left$/);
  await expect(turnLabels(page)).toHaveCount(1);
});

test('demo#11 demo#12 seat-row countdown: at the deadline the label shows "turn expired"', async ({ page }) => {
  await openTestTable(page, { maintainerTon: '0.05' });
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 3, 9] });

  await tick(page, 30);

  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toHaveText('on turn · ⚠ turn expired');
  await expect(turnLabels(page)).toHaveCount(1);
});

test('demo#11 demo#12 seat-row countdown: the label stays on the row on the chain while a waiting screen shows', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 4, 5, 1, 22] });
  await cardButton(page, 'Shoot').click();
  await expect(header(page)).toHaveText(/ · round \d+ · no move$/);

  await expect(turnLabels(page)).toHaveCount(1);
  await expect(page.getByTestId('next-step').getByRole('timer')).toHaveText(/^\d+ s left$/);
});

test('demo#11 demo#12 seat-row countdown: after a Shoot, the label moves to the row of the next player on turn', async ({ page }) => {
  await openTestTable(page);
  // Bob: 3♠ 9♠ hit 10♠. Alice: 4♠ 8♥.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 3, 20] });
  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toBeVisible();

  await cardButton(page, 'Shoot').click();

  await expect(playerRow(page, 'Alice').getByTestId('turn-label')).toHaveText(/^on turn · \d+ s left$/);
  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toHaveCount(0);
  await expect(turnLabels(page)).toHaveCount(1);
});

// demo.md *Round area*, **Next step line style**: the line while an adjacent-gates card of Alice waits and Bob is on turn.

const NEXT_STEP_BOB = /^Bob's turn runs · \d+ s left\. Click "No move, next round" to go to it\.$/;

const nextStep = (page: Page): ReturnType<Page['getByTestId']> => page.getByTestId('next-step');

/** Seats Bob and Alice. Bob shoots, so the adjacent-gates card of Alice waits and Bob is on turn on the chain. */
const adjacentCardOfAlice = async (page: Page, options: OpenConsoleOptions = {}): Promise<void> => {
  await openTestTable(page, options);
  // Bob: 3♠ 9♠ hit 10♠. Alice: 5♠ 6♠, adjacent. Bob: 2♠ 10♥, hit 5♥.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 4, 5, 1, 22, 30] });
  await cardButton(page, 'Shoot').click();
  await expect(header(page)).toHaveText(/^Alice · round \d+ · no move$/);
};

test('demo#10 demo#11 adjacent card with a live turn: the line and the row tell the live turn, the card shows Alice only', async ({ page }) => {
  await adjacentCardOfAlice(page, { maintainerTon: '0.05' });
  await tick(page, 4);

  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toHaveText(/^on turn · \d+ s left$/);
  await expect(playerRow(page, 'Alice').getByTestId('turn-label')).toHaveCount(0);
  await expect(nextStep(page)).toHaveText(NEXT_STEP_BOB);
  await expect(onTurnCard(page)).not.toContainText('Bob');
  await expect(page.getByTestId('readout-deadline')).toHaveCount(0);
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  await expect(onTurnCard(page).getByRole('button', { name: 'No move, next round' })).toBeEnabled();
});

test('demo#11 line style: at 10 s the line starts with the mark, at 11 s it does not, and the color is no accent', async ({ page }) => {
  await adjacentCardOfAlice(page, { maintainerTon: '0.05' });

  await tick(page, 19);

  await expect(nextStep(page).getByRole('timer')).toHaveText('11 s left');
  await expect(nextStep(page)).not.toContainText('⚠');
  await expect(nextStep(page)).toHaveAttribute('aria-live', 'polite');
  const heading = page.getByRole('heading', { name: /^Round #/ });
  const foreground = await heading.evaluate((element) => getComputedStyle(element).color);
  await expect(nextStep(page)).toHaveCSS('color', foreground);
  await expect(nextStep(page).getByRole('timer')).toHaveCSS('font-family', /Geist Mono|monospace/);

  await tick(page, 1);

  await expect(nextStep(page).getByRole('timer')).toHaveText('10 s left');
  await expect(nextStep(page)).toHaveText(/^⚠ Bob's turn runs/);
  await expect(nextStep(page)).toHaveCSS('color', foreground);
});

test('demo#10 adjacent card after the live deadline: the line asks for the faucet, the card has no overlay, and the click shows the stuck turn', async ({
  page,
}) => {
  await adjacentCardOfAlice(page, { maintainerTon: '0.05' });

  await tick(page, 30);

  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toHaveText('on turn · ⚠ turn expired');
  await expect(nextStep(page)).toHaveText(/^⚠ Bob's turn is expired\..*Faucet \+10 TON.*Click "No move, next round" on the on-turn card\.$/);
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  const button = onTurnCard(page).getByRole('button', { name: 'No move, next round' });
  await expect(button).toBeEnabled();

  await button.click();

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('timeout-overlay')).toBeVisible();
  await expect(page.getByTestId('timeout-overlay')).not.toContainText('has timed out');
  await expect(page.getByTestId('readout-deadline')).toHaveText('⚠ turn expired');
});

test('demo#10 adjacent card with a Timeout of the live turn: the card of Alice shows no overlay, and the click shows the Timed out overlay of Bob', async ({
  page,
}) => {
  await adjacentCardOfAlice(page);
  const table = await tableOfPage(page);
  const start = (await messageLog(page)).length;

  await tick(page, 31);
  await expect.poll(async () => (await messageLog(page)).slice(start).some(({ op, ok }) => op === 'Timeout' && ok)).toBe(true);

  await expect(onTurnCard(page)).not.toContainText('has timed out');
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  const { roundId } = await tableState(page, table);
  await expect(page.getByTestId('lag-line')).toHaveText(`Chain is at round ${roundId}, 1 screen left`);
  await onTurnCard(page).getByRole('button', { name: 'No move, next round' }).click();

  await expect(page.getByTestId('timeout-overlay')).toContainText('Bob has timed out');
});

test('demo#10 click in the second of the deadline: the card shows the turn of Bob, never a later turn', async ({ page }) => {
  await adjacentCardOfAlice(page, { maintainerTon: '0.05' });

  await tick(page, 30);
  await onTurnCard(page).getByRole('button', { name: 'No move, next round' }).click();

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('timeout-overlay')).toBeVisible();
});

test('demo#10 Timed out overlay with a live turn: the line names the live turn and the overlay shows no player of it', async ({ page }) => {
  await openTestTable(page);
  // Bob: 3♠ 9♠. Alice: 5♠ 8♥. Her turn times out. Then Bob: 2♠ 10♥.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 4, 20, 1, 22] });
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  await tick(page, 31);
  await expect.poll(async () => (await messageLog(page)).some(({ op, from, ok }) => op === 'Timeout' && ok && from !== 'Alice')).toBe(true);

  const overlay = page.getByTestId('timeout-overlay');
  await expect(overlay).toContainText('Alice has timed out');
  await expect(overlay).not.toContainText('Bob');
  await expect(playerRow(page, 'Bob').getByTestId('turn-label')).toHaveText(/^on turn · \d+ s left$/);
  await expect(nextStep(page)).toHaveText(/^Bob's turn runs · \d+ s left\. Click "Timed out, next round" to go to it\.$/);
  await expect(page.getByTestId('readout-deadline')).toHaveCount(0);
});

/** Leaves the adjacent-gates card of Alice and the Timed out screen of Bob unclicked, while the turn of Alice waits. */
const twoWaitingScreens = async (page: Page): Promise<string> => {
  await openTestTable(page);
  // Bob: 3♠ 9♠ hit 10♠. Alice: 5♠ 6♠, adjacent. Bob: 2♠ 10♥, times out. Alice: 4♠ 8♥.
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 9, 4, 5, 1, 22, 3, 20] });
  await cardButton(page, 'Shoot').click();
  await expect(header(page)).toHaveText(/^Alice · round \d+ · no move$/);
  const table = await tableOfPage(page);
  const start = (await messageLog(page)).length;

  await tick(page, 31);
  await expect.poll(async () => (await messageLog(page)).slice(start).some(({ op, ok }) => op === 'Timeout' && ok)).toBe(true);

  return table;
};

test('demo#11 more screens wait: the line counts the screens and names "Skip to now"', async ({ page }) => {
  await twoWaitingScreens(page);

  await expect(nextStep(page)).toContainText('1 more screen waits before it');
  await expect(nextStep(page)).toContainText('"Skip to now"');
});

test('demo#11 lag line text: it holds the round and the count, with no player name and no time', async ({ page }) => {
  const table = await twoWaitingScreens(page);

  const { roundId } = await tableState(page, table);
  await expect(page.getByTestId('lag-line')).toHaveText(`Chain is at round ${roundId}, 1 screen left`);
  await expect(page.getByTestId('lag-line')).not.toContainText(/Bob|Alice|Carol| s\b/);
});

test('demo#11 the live player acts from the waiting screen: the Shoot of Bob succeeds before his deadline', async ({ page }) => {
  await adjacentCardOfAlice(page);
  const start = (await messageLog(page)).length;

  await tick(page, 3);
  await expect(nextStep(page)).toHaveText(NEXT_STEP_BOB);
  await onTurnCard(page).getByRole('button', { name: 'No move, next round' }).click();
  await tick(page, 3);
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await cardButton(page, 'Shoot').click();

  await expect
    .poll(async () => (await messageLog(page)).slice(start).some(({ op, from, ok }) => op === 'Shoot' && from === 'Bob' && ok))
    .toBe(true);
});
