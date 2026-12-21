import type { Page } from '@playwright/test';
import { startedRound, timedOutRound } from '../src/chain/testnet/fake-events';
import { TABLE_A, predictionField, removedPrediction, tableState } from '../src/chain/testnet/fake-messages';
import { tick } from './support/console';
import { START_MS, seatOf, seatThree, threeSeatedState, timeoutOfAlice } from './support/predictions';
import type { Three } from './support/predictions';
import { cardButton, onTurnCard, takesFocus } from './support/scenarios';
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

// demo.md *Predictions*, **Predicted Timeout**: the "Timed out" overlay of a predicted Timeout of Alice.

const overlay = (page: Page) => page.getByTestId('timeout-overlay');
const nextRound = (page: Page) => overlay(page).getByRole('button', { name: 'Timed out, next round' });

/**
 * The confirmed state after the Timeout of Alice in round 1: the events `RoundEnded` (Timeout of Alice) and
 * `RoundStarted` of Bob, the turn of Bob in round 2 and a removed prediction with the outcome confirmed.
 */
const confirmedTimeout = (three: Three, prediction: ReturnType<typeof timeoutOfAlice> | null = null) => {
  const { alice, bob, carol } = three;

  return threeSeatedState(three, {
    table: tableState({
      seats: [seatOf(alice, 1, { timeoutCount: 1 }), seatOf(bob, 2), seatOf(carol, 3)],
      balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
      pot: '3000000000',
      roundId: '2',
      turn: { seatKey: 2, player: bob, gate1: 2, gate2: 11, deadline: SENT_AT + 31_000 },
    }),
    events: [startedRound({ lt: 10, roundId: 1, player: alice, gate1: 3, gate2: 9 }), timedOutRound(11, 1, alice), startedRound({ lt: 12, roundId: 2, player: bob, gate1: 2, gate2: 11 })],
    prediction,
    removedPredictions: [removedPrediction({ hash: 'h1', roundId: '1', player: alice, outcome: 'confirmed', reason: null, exitCode: null })],
  });
};

/** The prediction of a Timeout of Bob in round 2, with the turn of Carol. */
const timeoutOfBob = ({ alice, bob, carol }: Three, sentAt: number) =>
  predictionField({
    table: {
      seats: [seatOf(alice, 1, { timeoutCount: 1 }), seatOf(bob, 2, { timeoutCount: 1 }), seatOf(carol, 3)],
      balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
      pot: '3000000000',
      roundId: '2',
      turn: { seatKey: 3, player: carol, gate1: null, gate2: null, deadline: null },
    },
    messages: [{ kind: 'timeout', hash: 'h2', roundId: '2', player: bob, sentAt, endsRound: true }],
  });

test('demo#14 a predicted Timeout shows Timed out with the pending mark and an enabled button', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 31);
  // The positive case: with no prediction, Pass of the expired turn takes the focus above the waiting overlay.
  await expect(overlay(page)).toContainText("Alice's turn is expired.");
  expect(await takesFocus(cardButton(page, 'Pass'))).toBe(true);

  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, SENT_AT) }));

  await expect(overlay(page)).toContainText('Alice has timed out');
  const mark = overlay(page).getByTestId('pending-card');
  await expect(mark).toHaveText('pending');
  await expect(mark.locator('xpath=ancestor::*[@data-hint][1]')).toHaveAttribute('data-hint', HINT);
  await expect(nextRound(page)).toBeEnabled();
  expect(await takesFocus(cardButton(page, 'Pass'))).toBe(false);
  expect(await takesFocus(cardButton(page, 'Shoot'))).toBe(false);
});

test('demo#14 the confirmed Timeout after the click shows no second Timed out screen', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 31);
  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, SENT_AT) }));
  await expect(overlay(page)).toContainText('Alice has timed out');

  await nextRound(page).click();
  await expect(onTurnCard(page)).not.toContainText('Alice has timed out');
  backend.sendState(TABLE_A, confirmedTimeout(three, timeoutOfBob(three, SENT_AT + 1_000)));

  // The positive case: the new predicted Timeout of Bob shows its own overlay.
  await expect(overlay(page)).toContainText('Bob has timed out');
  await expect(onTurnCard(page)).not.toContainText('Alice has timed out');
  await expect(page.getByTestId('history-entry').first()).toHaveAttribute('data-outcome', 'timeout');
});

test('demo#14 the confirmed Timeout before the click keeps the overlay and removes the mark', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 31);
  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, SENT_AT) }));
  await expect(overlay(page).getByTestId('pending-card')).toBeVisible();

  backend.sendState(TABLE_A, confirmedTimeout(three));

  await expect(overlay(page).getByTestId('pending-card')).toHaveCount(0);
  await expect(overlay(page)).toContainText('Alice has timed out');
  await nextRound(page).click();
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  await expect(overlay(page)).toHaveCount(0);
});

// Before the turn deadline: the turn of Alice runs 10 s more, and the estimated turn of Bob 30 s.
const EARLY_SENT_AT = START_MS + 20_000;

test('demo#14 while the predicted Timeout overlay waits, the card shows the confirmed turn of Alice', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 20);

  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, EARLY_SENT_AT) }));

  await expect(overlay(page)).toContainText('Alice has timed out');
  await expect(onTurnCard(page).getByTestId('readout-deadline')).toHaveText('10 s left');
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Alice');
  await expect(onTurnCard(page)).not.toContainText('Bob');
  await expect(onTurnCard(page)).not.toContainText('Waits for the chain to start this turn.');
});

test('demo#14 while the predicted Timeout overlay waits, the Next step line names the label', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  await tick(page, 20);

  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: timeoutOfAlice(three, EARLY_SENT_AT) }));

  await expect(page.getByTestId('next-step')).toHaveText('Bob\'s turn runs · ≈ 30 s left. Click "Timed out, next round" to go to it.');
});
