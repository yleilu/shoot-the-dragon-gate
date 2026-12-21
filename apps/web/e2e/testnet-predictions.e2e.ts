import type { Page } from '@playwright/test';
import { TABLE_A } from '../src/chain/testnet/fake-messages';
import { tick } from './support/console';
import { START_MS, seatThree, threeSeatedState, timeoutOfAlice } from './support/predictions';
import { expect, test } from './support/test';

// demo.md *Predictions*: the pending mark and the shown copy on the rows.

const HINT = 'Predicted from Timeout of Alice. The chain did not confirm it yet.';
const SENT_AT = START_MS + 31_000;

const pendingIds = (page: Page): Promise<(string | null)[]> =>
  page.locator('[data-testid^="pending-"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-testid')));

test('demo#13 a predicted Timeout marks the rows and keeps the status bar confirmed', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 31);

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      prediction: timeoutOfAlice(three, SENT_AT),
      maintainer: { lastTimeout: { roundId: '1', sentAt: SENT_AT, state: 'sent' }, timeoutFailing: null },
    }),
  );

  const alice = page.getByTestId('pending-row-Alice');
  const bob = page.getByTestId('pending-row-Bob');
  await expect(alice).toHaveText('pending');
  await expect(bob).toHaveText('pending');
  await expect(alice.locator('xpath=ancestor::*[@data-hint][1]')).toHaveAttribute('data-hint', HINT);
  await expect(bob.locator('xpath=ancestor::*[@data-hint][1]')).toHaveAttribute('data-hint', HINT);
  await expect(page.getByTestId('seated-row-Bob').getByTestId('turn-label')).toHaveText(/^on turn · ≈ \d+ s left$/);
  await expect(page.getByTestId('seated-row-Alice').getByTestId('turn-label')).toHaveCount(0);
  await expect(page.getByTestId('timeout-state')).toHaveText('Timeout due at 12:00:30');
  await expect(page.getByTestId('last-timeout')).toHaveText('sent · round 1');
  await expect(page.getByTestId('pending-row-Carol')).toHaveCount(0);
  await expect(page.getByTestId('pending-ring')).toBeVisible();
});

test('demo#13 the confirmed state removes each pending mark', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 31);
  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, SENT_AT) }));
  // The positive case: the mark shows while the prediction holds.
  await expect(page.getByTestId('pending-row-Alice')).toBeVisible();

  backend.sendState(TABLE_A, threeSeatedState(three));

  await expect(page.getByTestId('seated-row-Alice')).toBeVisible();
  expect(await pendingIds(page)).toEqual([]);
});

test('demo#12 each pending mark is muted while the table channel is offline', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 31);
  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, SENT_AT) }));
  const mark = page.getByTestId('pending-row-Bob');
  const label = page.getByTestId('seated-row-Bob').getByTestId('turn-label');
  // The positive case: with the channel open, neither value is marked as old.
  await expect(mark).toBeVisible();
  await expect(mark.locator('xpath=ancestor-or-self::*[@data-stale="true"]')).toHaveCount(0);

  await backend.closeTable(TABLE_A, 1006);

  await expect(mark.locator('xpath=ancestor-or-self::*[@data-stale="true"]')).toHaveCount(1);
  await expect(label.locator('xpath=descendant-or-self::*[@data-stale="true"]').first()).toBeAttached();
});

test('demo#13 a predicted pot shows its value with a pending mark, and the confirmed state removes the mark', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await expect(page.getByTestId('pot-size')).toHaveText('3.00');
  await expect(page.getByTestId('pending-pot')).toHaveCount(0);
  const prediction = timeoutOfAlice(three, SENT_AT);

  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: { ...prediction, table: { ...prediction.table, pot: '4000000000' } } }));

  await expect(page.getByTestId('pending-pot')).toHaveText('pending');
  await expect(page.getByTestId('pot-size')).toHaveText('4.00');
  backend.sendState(TABLE_A, threeSeatedState(three));
  await expect(page.getByTestId('pending-pot')).toHaveCount(0);
  await expect(page.getByTestId('pot-size')).toHaveText('3.00');
});
