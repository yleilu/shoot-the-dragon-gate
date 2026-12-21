import type { Page } from '@playwright/test';
import { tick } from './support/console';
import { carolLosesHerBalance, clickScreensUntil, hasEntry, passWithPresetUntil } from './support/flow';
import { cardButton, onTurnCard } from './support/scenarios';
import { openTestTable, playerRow, seatTwo } from './support/table';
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
