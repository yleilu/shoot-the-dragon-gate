import type { Page } from '@playwright/test';
import { startedRound, timedOutRound } from '../src/chain/testnet/fake-events';
import { TABLE_A, consoleMessage, predictionField, removedPrediction, stateMessage, tableState } from '../src/chain/testnet/fake-messages';
import { tick } from './support/console';
import { installFakeBackend, openTestnetConsole } from './support/fake-backend';
import { START_MS, seatOf, seatThree, threeSeatedState, timeoutOfAlice } from './support/predictions';
import type { Three } from './support/predictions';
import { expectHint } from './support/reaction';
import { cardButton, onTurnCard, takesFocus } from './support/scenarios';
import { expect, test } from './support/test';

// demo.md *Predictions*: the pending mark and the shown copy on the rows.

const HINT = 'Predicted from Timeout of Alice. The chain did not confirm it yet.';
// The hint of the pending mark on the on-turn card names no player (intent 10).
const CARD_HINT = 'The backend predicted this state. The chain did not confirm it yet.';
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
  await expect(mark.locator('xpath=ancestor::*[@data-hint][1]')).toHaveAttribute('data-hint', CARD_HINT);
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

// demo.md *Predictions*, **Predicted turn**: the turn screen of a predicted turn has no action.

/**
 * Clicks "Timed out, next round" over the predicted Timeout of Alice, sent at `SENT_AT`, 31 s after the start. The block
 * time of the state message is the send time, so the chain time then moves with the browser clock.
 */
const clickPredictedTimeout = async (page: Page) => {
  const seated = await seatThree(page);
  await tick(page, 31);
  seated.backend.sendState(TABLE_A, threeSeatedState(seated.three, { blockTime: SENT_AT, prediction: timeoutOfAlice(seated.three, SENT_AT) }));
  await nextRound(page).click();

  return seated;
};

test('demo#14 after the click the card shows the predicted turn of Bob with no action', async ({ page }) => {
  const { backend } = await clickPredictedTimeout(page);
  const card = onTurnCard(page);

  await expect(card.getByTestId('turn-player')).toHaveText('Bob');
  await expect(card.getByTestId('pending-card')).toHaveText('pending');
  await expect(card.getByTestId('pending-card').locator('xpath=ancestor::*[@data-hint][1]')).toHaveAttribute('data-hint', CARD_HINT);
  // The estimated deadline is the send time plus the turn time of 30 s, at the chain time of the send.
  await expect(card.getByTestId('readout-deadline')).toHaveText('≈ 30 s left');
  // The row of Bob shows the same estimated countdown as the card.
  await expect(page.getByTestId('seated-row-Bob').getByTestId('turn-label')).toHaveText('on turn · ≈ 30 s left');
  await expect(card.getByTestId('readout-deadline').locator('xpath=ancestor::*[@data-hint][1]')).toHaveAttribute(
    'data-hint',
    'Estimated from the send time of the Timeout plus the turn time. The round start on the chain sets the turn deadline.',
  );
  await expect(card.getByTestId('readout-balance')).toHaveText('5.00');
  await expect(card.getByTestId('readout-pot')).toHaveText('3.00');
  await expect(card).toContainText('Waits for the chain to start this turn. The round start gives the gate cards and enables the bet controls, Pass and Shoot.');
  await expect(overlay(page)).toHaveCount(0);
  await expect(cardButton(page, 'Pass')).toHaveCount(0);
  await expect(cardButton(page, 'Shoot')).toHaveCount(0);
  await expect(card.locator('[data-testid^="card-face"]')).toHaveCount(0);
  await expect(card.getByRole('slider')).toHaveCount(0);
  await expect(card.getByRole('radio')).toHaveCount(0);
  await expect(card).not.toContainText('Alice');
  await expect(page.getByTestId('next-step')).toHaveText('Wait for the chain to start the turn of Bob.');
  expect(backend.relayed).toEqual([]);
});

test('demo#14 a prediction with no shown turn gives No turn', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  const { alice, bob } = three;
  // Alice and Bob are seated, and Alice has one Timeout. Her second Timeout removes her seat, so one seat is too few for a turn.
  const confirmed = (overrides = {}) =>
    threeSeatedState(three, {
      table: tableState({
        seats: [seatOf(alice, 1, { timeoutCount: 1 }), seatOf(bob, 2)],
        balances: [alice, bob].map((player) => ({ player, balance: '5000000000' })),
        pot: '2000000000',
        turn: { seatKey: 1, player: alice, gate1: 3, gate2: 9, deadline: START_MS + 30_000 },
      }),
      ...overrides,
    });
  backend.sendState(TABLE_A, confirmed());
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
  await tick(page, 31);
  const prediction = predictionField({
    table: {
      seats: [seatOf(bob, 2)],
      balances: [alice, bob].map((player) => ({ player, balance: '5000000000' })),
      pot: '2000000000',
      roundId: '1',
      turn: null,
    },
    messages: [{ kind: 'timeout', hash: 'h1', roundId: '1', player: alice, sentAt: SENT_AT, endsRound: true }],
  });
  backend.sendState(TABLE_A, confirmed({ prediction }));
  await expect(overlay(page)).toContainText('Alice leaves the seat');

  await nextRound(page).click();

  await expect(onTurnCard(page)).toHaveText('No turn');
  await expect(overlay(page)).toHaveCount(0);
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveCount(0);
  await expect(onTurnCard(page).getByTestId('readout-deadline')).toHaveCount(0);
});

test('demo#14 the estimated countdown stops at ≈ 0 s', async ({ page }) => {
  await clickPredictedTimeout(page);
  // The positive case: the estimated countdown runs before the estimated deadline.
  await expect(onTurnCard(page).getByTestId('readout-deadline')).toHaveText('≈ 30 s left');

  await tick(page, 40);

  await expect(onTurnCard(page).getByTestId('readout-deadline')).toHaveText('≈ 0 s left');
  await expect(page.getByTestId('seated-row-Bob').getByTestId('turn-label')).toHaveText('on turn · ≈ 0 s left');
  await expect(overlay(page)).toHaveCount(0);
});

test('demo#14 the confirmed RoundStarted of Bob gives the normal turn screen', async ({ page }) => {
  const { backend, three } = await clickPredictedTimeout(page);
  await expect(cardButton(page, 'Pass')).toHaveCount(0);

  backend.sendState(TABLE_A, confirmedTimeout(three));

  await expect(cardButton(page, 'Pass')).toBeEnabled();
  await expect(cardButton(page, 'Shoot')).toBeEnabled();
  // The deadline of the state message is 31 s after the chain time.
  await expect(onTurnCard(page).getByTestId('readout-deadline')).toHaveText('31 s left');
  await expect(onTurnCard(page).getByTestId('pending-card')).toHaveCount(0);
});

test('demo#13 a card Pass moves the card to the predicted turn at once', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  const { alice, bob, carol } = three;
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Alice');

  await cardButton(page, 'Pass').click();
  await expect.poll(() => backend.hashes).toEqual(['00']);
  const passOfAlice = predictionField({
    table: {
      seats: [seatOf(alice, 1), seatOf(bob, 2), seatOf(carol, 3)],
      balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
      pot: '3000000000',
      roundId: '1',
      turn: { seatKey: 2, player: bob, gate1: null, gate2: null, deadline: null },
    },
    messages: [{ kind: 'pass', hash: '00', roundId: '1', player: alice, sentAt: START_MS, endsRound: true }],
  });
  backend.sendState(TABLE_A, threeSeatedState(three, { prediction: passOfAlice }));

  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  await expect(onTurnCard(page).getByTestId('pending-card')).toHaveText('pending');
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.getByTestId('row-card-Alice')).toContainText('Pass (card)');
  await expect(page.getByTestId('row-card-result-Alice')).toHaveText('sending');

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      table: tableState({
        seats: [seatOf(alice, 1), seatOf(bob, 2), seatOf(carol, 3)],
        balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
        pot: '3000000000',
        roundId: '2',
        turn: { seatKey: 2, player: bob, gate1: 2, gate2: 11, deadline: START_MS + 31_000 },
      }),
      events: [startedRound({ lt: 10, roundId: 1, player: alice, gate1: 3, gate2: 9 }), { ...startedRound({ lt: 11, roundId: 2, player: bob, gate1: 2, gate2: 11 }), hash: '00' }],
    }),
  );

  await expect(page.getByTestId('row-card-result-Alice')).toHaveText('ok');
  await expect(cardButton(page, 'Pass')).toBeEnabled();
  expect(await pendingIds(page)).toEqual([]);
});

// demo.md *Predictions*, **Rollbacks** and **Rollback line**: the rollback line and the rolled-back entry.

const WRONG_ROUND = 'The table refused it with 1304 WrongRoundId.';
const CHANGED = 'The round on the chain changed before it arrived.';
const LINE = '⚠ Prediction rolled back: Timeout of Alice. ';

const rollbackLine = (page: Page) => page.getByTestId('rollback-line');
const rollbackEntries = (page: Page) => page.getByTestId('history-rollback');

/** A rolled-back Timeout of Alice in round 1, with a reason. */
const timeoutRolledBack = ({ alice }: Three, reason: 'exitCode' | 'messageExpired' | 'roundChanged' | 'timeoutFailing' | 'differs', exitCode: number | null = null) =>
  removedPrediction({ hash: 'h1', roundId: '1', player: alice, outcome: 'rolledBack', reason, exitCode });

/** Shows the predicted Timeout of Alice and clicks "Timed out, next round". Then the state message of the rollback is next. */
const clickedTimeout = async (page: Page) => {
  const seated = await seatThree(page);
  await tick(page, 31);
  seated.backend.sendState(TABLE_A, threeSeatedState(seated.three, { blockTime: SENT_AT, prediction: timeoutOfAlice(seated.three, SENT_AT) }));
  await nextRound(page).click();
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  // The positive case: no rollback line shows before the rollback.
  await expect(rollbackLine(page)).toHaveCount(0);

  return seated;
};

const expectRolledBack = async (page: Page, reasonText: string) => {
  await expect(rollbackLine(page)).toHaveText(`${LINE}${reasonText}Dismiss`);
  await expect(rollbackLine(page)).toHaveAttribute('aria-live', 'polite');
  const first = page.getByTestId('history').locator('tbody tr').first();
  await expect(first).toHaveAttribute('data-testid', 'history-rollback');
  await expect(first).toContainText('⚠ rolled back');
  await expect(first).toContainText(reasonText);
  expect(await pendingIds(page)).toEqual([]);
};

const dismiss = async (page: Page, backend: { readonly relayed: readonly string[] }) => {
  await rollbackLine(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(rollbackLine(page)).toHaveCount(0);
  await expect(rollbackEntries(page)).toHaveCount(1);
  expect(backend.relayed).toEqual([]);
};

test('demo#7 each rollback reason of a predicted Timeout: exitCode 1304', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);

  backend.sendState(TABLE_A, threeSeatedState(three, { blockTime: SENT_AT, removedPredictions: [timeoutRolledBack(three, 'exitCode', 1304)] }));

  await expectRolledBack(page, WRONG_ROUND);
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Alice');
  await expect(overlay(page)).toContainText("Alice's turn is expired.");
  await dismiss(page, backend);
});

test('demo#7 each rollback reason of a predicted Timeout: messageExpired', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);

  backend.sendState(TABLE_A, threeSeatedState(three, { blockTime: SENT_AT, removedPredictions: [timeoutRolledBack(three, 'messageExpired')] }));

  await expectRolledBack(page, 'It did not reach the chain before it expired: R3 MessageExpired.');
  await expect(overlay(page)).toContainText("Alice's turn is expired.");
  await dismiss(page, backend);
});

test('demo#7 each rollback reason of a predicted Timeout: roundChanged', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);

  // The events of the new round would sit above the rollback: the console read them in the same message. So the state has none.
  backend.sendState(TABLE_A, { ...confirmedTimeout(three), events: [], removedPredictions: [timeoutRolledBack(three, 'roundChanged')] });

  await expectRolledBack(page, CHANGED);
  // The state of the changed round: the turn of Bob in round 2.
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  await expect(overlay(page)).toHaveCount(0);
  await dismiss(page, backend);
});

test('demo#7 each rollback reason of a predicted Timeout: timeoutFailing', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      blockTime: SENT_AT,
      maintainer: { lastTimeout: null, timeoutFailing: { exitCode: 1100 } },
      removedPredictions: [timeoutRolledBack(three, 'timeoutFailing')],
    }),
  );

  await expectRolledBack(page, 'The Timeouts of this round fail with exit code 1100.');
  await expect(overlay(page)).toContainText('The Timeouts of this round fail with exit code 1100. Report it as a defect, with the code.');
  await dismiss(page, backend);
});

test('demo#7 a later state message with the same removal shows no second line', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);
  const removed = [timeoutRolledBack(three, 'exitCode', 1304)];
  const state = threeSeatedState(three, { blockTime: SENT_AT, removedPredictions: removed });
  backend.sendState(TABLE_A, state);
  await expect(rollbackLine(page)).toBeVisible();
  await dismiss(page, backend);

  // The pot marks that the console processed the state message.
  const { alice, bob, carol } = three;
  const bigPot = tableState({
    seats: [seatOf(alice, 1), seatOf(bob, 2), seatOf(carol, 3)],
    balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
    pot: '4000000000',
    turn: { seatKey: 1, player: alice, gate1: 3, gate2: 9, deadline: START_MS + 30_000 },
  });
  backend.sendState(TABLE_A, { ...state, table: bigPot });
  await expect(page.getByTestId('pot-size')).toHaveText('4.00');

  await expect(rollbackLine(page)).toHaveCount(0);
  await expect(rollbackEntries(page)).toHaveCount(1);
  // The positive case: a new rollback shows the line again.
  backend.sendState(TABLE_A, { ...state, removedPredictions: [...removed, { ...timeoutRolledBack(three, 'messageExpired'), hash: 'h2' }] });
  await expect(rollbackLine(page)).toContainText('R3 MessageExpired');
  await expect(rollbackEntries(page)).toHaveCount(2);
});

test('demo#7 the reason differs', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  const { alice, bob, carol } = three;
  await tick(page, 31);
  backend.sendState(TABLE_A, threeSeatedState(three, { blockTime: SENT_AT, prediction: timeoutOfAlice(three, SENT_AT) }));
  await expect(onTurnCard(page).getByTestId('pending-card')).toHaveText('pending');

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      blockTime: SENT_AT,
      table: tableState({
        seats: [seatOf(alice, 1, { timeoutCount: 1 }), seatOf(bob, 2), seatOf(carol, 3)],
        balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
        pot: '3000000000',
        roundId: '2',
        turn: { seatKey: 3, player: carol, gate1: 5, gate2: 12, deadline: SENT_AT + 30_000 },
      }),
      removedPredictions: [timeoutRolledBack(three, 'differs')],
    }),
  );

  await expectRolledBack(page, 'The chain applied it with a different result, for example after a Join that came first.');
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Carol');
});

test('demo#7 a removal of the first state message gives an entry and no line', async ({ page }) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleMessage({ tables: [TABLE_A], wallets: addresses.map((address) => ({ address, seqno: 0, ton: '10000000000', dgs: '0' })) })],
    tables: { [TABLE_A]: { states: [stateMessage({ removedPredictions: [removedPrediction({ outcome: 'rolledBack', reason: 'roundChanged', exitCode: null })] })] } },
  });
  await openTestnetConsole(page);

  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);

  await expect(rollbackEntries(page)).toHaveCount(1);
  await expect(rollbackEntries(page)).toContainText(CHANGED);
  await expect(rollbackLine(page)).toHaveCount(0);
  expect(backend.relayed).toEqual([]);
});

// The seat text of the header of the on-turn card.
const cardSeat = (page: Page) => onTurnCard(page).locator('header').getByText(/^seat \d+$/);

test('demo#13 the header of the on-turn card shows the place of the seat in the shown copy', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  const { alice, bob, carol } = three;
  const bobOnTurn = { seatKey: 2, player: bob, gate1: 2, gate2: 11, deadline: START_MS + 30_000 };
  const confirmed = tableState({
    seats: [seatOf(alice, 1), seatOf(bob, 2), seatOf(carol, 3)],
    balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
    pot: '3000000000',
    turn: bobOnTurn,
  });
  backend.sendState(TABLE_A, threeSeatedState(three, { table: confirmed }));
  // The positive case: with no prediction, the confirmed copy gives the place 2 of Bob.
  await expect(cardSeat(page)).toHaveText('seat 2');

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      table: confirmed,
      prediction: predictionField({
        table: {
          seats: [seatOf(bob, 2), seatOf(carol, 3)],
          balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
          pot: '3000000000',
          roundId: '1',
          turn: { ...bobOnTurn, gate1: null, gate2: null, deadline: null },
        },
        messages: [{ kind: 'leave', hash: 'hl', roundId: '1', player: alice, sentAt: START_MS, endsRound: false }],
      }),
    }),
  );

  await expect(page.getByTestId('bench-row-Alice')).toBeVisible();
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  await expect(cardSeat(page)).toHaveText('seat 1');
});

test('demo#7 a rolled-back Leave of a player not on turn', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  const { alice, bob, carol } = three;
  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      prediction: predictionField({
        table: {
          seats: [seatOf(alice, 1), seatOf(bob, 2)],
          balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
          pot: '3000000000',
          roundId: '1',
          turn: { seatKey: 1, player: alice, gate1: null, gate2: null, deadline: null },
        },
        messages: [{ kind: 'leave', hash: 'hl', roundId: '1', player: carol, sentAt: START_MS, endsRound: false }],
      }),
    }),
  );
  await expect(page.getByTestId('pending-row-Carol')).toHaveText('pending');
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Alice');
  await expect(onTurnCard(page).getByTestId('pending-card')).toHaveCount(0);

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, { removedPredictions: [removedPrediction({ kind: 'leave', hash: 'hl', roundId: '1', player: carol, outcome: 'rolledBack', reason: 'exitCode', exitCode: 1201 })] }),
  );

  await expect(page.getByTestId('seated-row-Carol')).toBeVisible();
  await expect(rollbackLine(page)).toContainText('⚠ Prediction rolled back: Leave of Carol. The table refused it with 1201');
  await expect(rollbackEntries(page)).toContainText('Carol');
  await expect(rollbackEntries(page)).toContainText('Leave');
  expect(await pendingIds(page)).toEqual([]);
});

test('demo#13 a rollback while a card Pass waits', async ({ page }) => {
  const { backend, three } = await seatThree(page);
  const { alice, bob, carol } = three;
  await cardButton(page, 'Pass').click();
  await expect.poll(() => backend.hashes).toEqual(['00']);
  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      prediction: predictionField({
        table: {
          seats: [seatOf(alice, 1), seatOf(bob, 2), seatOf(carol, 3)],
          balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
          pot: '3000000000',
          roundId: '1',
          turn: { seatKey: 2, player: bob, gate1: null, gate2: null, deadline: null },
        },
        messages: [{ kind: 'pass', hash: '00', roundId: '1', player: alice, sentAt: START_MS, endsRound: true }],
      }),
    }),
  );
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('row-card-Alice')).toContainText('Pass (card)');

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, { removedPredictions: [removedPrediction({ kind: 'pass', hash: '00', roundId: '1', player: alice, outcome: 'rolledBack', reason: 'roundChanged', exitCode: null })] }),
  );

  await expect(rollbackLine(page)).toHaveText(`⚠ Prediction rolled back: Pass of Alice. ${CHANGED}Dismiss`);
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Alice');
  // The card shows the turn of Alice again, so its own result line holds the reaction of the Pass, and the row keeps no copy.
  await expect(onTurnCard(page).getByTestId('card-result')).toHaveText('sending');
  await expect(page.getByTestId('row-card-Alice')).toHaveCount(0);
});

test('demo#14 a rollback of the Timeout cancels the acknowledgment, so a later confirmed Timeout shows its screen', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);
  backend.sendState(TABLE_A, threeSeatedState(three, { blockTime: SENT_AT, removedPredictions: [timeoutRolledBack(three, 'exitCode', 1304)] }));
  await expect(rollbackLine(page)).toBeVisible();

  backend.sendState(TABLE_A, confirmedTimeout(three));

  await expect(overlay(page)).toContainText('Alice has timed out');
});

test('demo#14 a rollback cancels the acknowledgment once, so a later acknowledgment of the round stays over a page change', async ({ page }) => {
  const { backend, three } = await clickedTimeout(page);
  const rolledBack = [timeoutRolledBack(three, 'exitCode', 1304)];
  backend.sendState(TABLE_A, threeSeatedState(three, { blockTime: SENT_AT, removedPredictions: rolledBack }));
  await expect(rollbackLine(page)).toBeVisible();
  // A second predicted Timeout of Alice in the same round, with a new hash.
  const again = timeoutOfAlice(three, SENT_AT);
  const second = { ...again, messages: again.messages.map((message) => ({ ...message, hash: 'h3' })) };
  backend.sendState(TABLE_A, threeSeatedState(three, { blockTime: SENT_AT, prediction: second, removedPredictions: rolledBack }));
  // The positive case: the rollback cancelled the first acknowledgment, so the second prediction shows its overlay.
  await expect(overlay(page)).toContainText('Alice has timed out');
  await nextRound(page).click();
  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');

  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await expect(onTurnCard(page)).toHaveCount(0);
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);

  await expect(onTurnCard(page).getByTestId('turn-player')).toHaveText('Bob');
  await expect(overlay(page)).toHaveCount(0);
});

// demo.md *Predictions*, **Blocked actions**: each action that depends on a predicted change waits for the confirmation.

const WAIT = 'The chain did not confirm the Timeout of Alice yet. The confirmation enables this control.';

/** The table of Alice with 1 Timeout, the turn of Alice and max seats 3: the confirmed copy before her second Timeout. */
const aliceOnTimeoutOne = ({ alice, bob, carol }: Three) =>
  tableState({
    seats: [seatOf(alice, 1, { timeoutCount: 1 }), seatOf(bob, 2), seatOf(carol, 3)],
    balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
    pot: '3000000000',
    roundId: '1',
    turn: { seatKey: 1, player: alice, gate1: 3, gate2: 9, deadline: START_MS + 30_000 },
  });

/** The table after the second Timeout of Alice: her seat is gone and the turn is of Bob. */
const aliceRemoved = <Gates extends object>({ alice, bob, carol }: Three, roundId: string, turn: Gates) => ({
  seats: [seatOf(bob, 2), seatOf(carol, 3)],
  balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
  pot: '3000000000',
  roundId,
  turn: { seatKey: 2, player: bob, ...turn },
});

const removalPrediction = (three: Three) =>
  predictionField({
    table: aliceRemoved(three, '1', { gate1: null, gate2: null, deadline: null }),
    messages: [{ kind: 'timeout', hash: 'h1', roundId: '1', player: three.alice, sentAt: SENT_AT, endsRound: true }],
  });

/** Shows the confirmed copy with Alice on 1 Timeout, then the prediction that removes her seat. */
const predictedRemoval = async (page: Page) => {
  const seated = await seatThree(page);
  const { backend, three } = seated;
  backend.sendState(TABLE_A, threeSeatedState(three, { table: aliceOnTimeoutOne(three) }));
  await tick(page, 31);
  // The positive case: with no prediction, the seat button of Bob is enabled.
  await expect(page.getByTestId('seat-button-Bob')).not.toHaveAttribute('aria-disabled', 'true');
  backend.sendState(TABLE_A, threeSeatedState(three, { table: aliceOnTimeoutOne(three), blockTime: SENT_AT, prediction: removalPrediction(three) }));
  await expect(page.getByTestId('bench-row-Alice')).toBeVisible();

  return seated;
};

test('demo#15 misuse cases 46 to 49: each action that the predicted removal blocks sends nothing and shows its hint', async ({ page }) => {
  const { backend } = await predictedRemoval(page);
  // The shown copy has no seat of Alice, so the header of her confirmed turn under the overlay keeps her confirmed place.
  await expect(cardSeat(page)).toHaveText('seat 1');

  const join = page.getByTestId('seat-button-Alice');
  await expect(join).toHaveText('Join');
  await expectHint(page, join, WAIT);
  await expectHint(page, page.getByTestId('move-withdraw-Alice'), WAIT);
  await page.getByTestId('move-deposit-Alice').click();
  await expectHint(page, page.getByRole('dialog').getByRole('radio', { name: 'Withdraw', exact: true }), WAIT);
  await page.keyboard.press('Escape');
  await expectHint(page, page.getByTestId('seat-button-Bob'), WAIT);
  await expectHint(page, page.getByTestId('seat-button-Dave'), WAIT);
  expect(backend.relayed).toEqual([]);
  // The positive case: the Deposit button of Alice stays enabled, so the block covers only the actions that depend on the change.
  await expect(page.getByTestId('move-deposit-Alice')).not.toHaveAttribute('aria-disabled', 'true');
});

test('demo#15 misuse cases 46 to 49: after the rollback Alice is seated and the buttons follow the confirmed copy', async ({ page }) => {
  const { backend, three } = await predictedRemoval(page);

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      table: aliceOnTimeoutOne(three),
      blockTime: SENT_AT,
      removedPredictions: [removedPrediction({ hash: 'h1', roundId: '1', player: three.alice, outcome: 'rolledBack', reason: 'exitCode', exitCode: 1304 })],
    }),
  );

  const leave = page.getByTestId('seat-button-Alice');
  await expect(leave).toHaveText('Leave');
  await expect(leave).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('seat-button-Bob')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('seat-button-Dave')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('seat-button-Dave')).toHaveText('Join');
});

test('demo#15 misuse cases 46 to 49: after the confirmed Timeout the seat button of Alice shows Join and is enabled', async ({ page }) => {
  const { backend, three } = await predictedRemoval(page);

  backend.sendState(
    TABLE_A,
    threeSeatedState(three, {
      table: tableState(aliceRemoved(three, '2', { gate1: 2, gate2: 11, deadline: SENT_AT + 31_000 })),
      blockTime: SENT_AT,
      events: [startedRound({ lt: 10, roundId: 1, player: three.alice, gate1: 3, gate2: 9 }), timedOutRound(11, 1, three.alice), startedRound({ lt: 12, roundId: 2, player: three.bob, gate1: 2, gate2: 11 })],
      removedPredictions: [removedPrediction({ hash: 'h1', roundId: '1', player: three.alice, outcome: 'confirmed', reason: null, exitCode: null })],
    }),
  );

  const join = page.getByTestId('seat-button-Alice');
  await expect(join).toHaveText('Join');
  await expect(join).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('move-withdraw-Alice')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('seat-button-Bob')).not.toHaveAttribute('aria-disabled', 'true');
});
