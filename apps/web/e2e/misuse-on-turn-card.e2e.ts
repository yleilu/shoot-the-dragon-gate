import type { Locator, Page } from '@playwright/test';
import { formatClock } from '../src/game/format';
import { chainTime, messageLog, tick } from './support/console';
import { clickScreensUntil, sendPreset, sendRanks, tableState } from './support/flow';
import type { RankNames } from './support/flow';
import type { Preset } from './support/next-cards';
import { expectHint, expectReaction, logLength, settledReaction, stateOf } from './support/reaction';
import type { ExpectedReaction } from './support/reaction';
import { recordStates } from './support/pending';
import { cardButton, lowerBetTo, onTurnCard, quickStep, raiseBetTo } from './support/scenarios';
import { deposit, openTestTable, playerRow, rowAction } from './support/table';
import type { OpenConsoleOptions } from './support/console';
import { expect, test } from './support/test';

// demo.md *Misuse cases* 8 to 19: the actions of the on-turn card. Each test sets the cards with
// the next cards control and the balances with deposits. The test table has a blind of 1 DGS and a
// turn time of 30 s.

const TURN_SECONDS = 30;
const LOCK_SECONDS = 2;
const DEADLINE_LOCK_HINT = 'The turn deadline is 2 s away or less. The next turn enables this control. Pass and Shoot stay enabled.';

interface SeatOptions {
  /** The DGS that Bob and Alice deposit. Bob joins first, so Bob is on turn with the cards. */
  readonly bob: string;
  readonly alice: string;
  /** The cards of the first round: a preset, or the rank names of Gate 1, Gate 2 and the hit card. */
  readonly cards: Preset | RankNames;
  readonly console?: OpenConsoleOptions;
}

/** Opens the test table, deposits, sets the cards of the first round and seats Bob, then Alice. */
const seatBobOnTurn = async (page: Page, { bob, alice, cards, console = {} }: SeatOptions): Promise<string> => {
  const table = await openTestTable(page, console);
  await deposit(page, 'Bob', bob);
  await deposit(page, 'Alice', alice);
  await (typeof cards === 'string' ? sendPreset(page, cards) : sendRanks(page, cards));
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');

  return table;
};

/** Presses a button of the card and checks the refusal below Pass and Shoot, with the state unchanged. */
const expectCardRefusal = async (page: Page, button: 'Shoot' | 'Pass', expected: ExpectedReaction): Promise<void> => {
  const table = await page.evaluate(() => window.location.hash.replace('#/table/', ''));
  const before = await stateOf(page, table);

  await cardButton(page, button).click();

  await expectReaction(page, 'card-result', expected);
  expect(await stateOf(page, table)).toEqual(before);
};

/**
 * A press of Shoot, then a press of Pass of the card while the Shoot is pending: the press of Pass
 * comes when the card shows the disabled Shoot, before the Shoot can end.
 */
const pressShootThenPass = (page: Page): Promise<void> =>
  onTurnCard(page).evaluate(async (card: HTMLElement) => {
    const button = (label: string): HTMLButtonElement => {
      const found = [...card.querySelectorAll('button')].find((element) => element.textContent?.trim() === label);
      if (found === undefined) {
        throw new Error(`The card has no button ${label}`);
      }

      return found;
    };
    button('Shoot').click();
    await new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (button('Shoot').getAttribute('aria-disabled') === 'true') {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(card, { subtree: true, childList: true, attributes: true });
    });
    button('Pass').click();
  });

/**
 * Records, after each change of the page, the spinner and the disabled state of the Pass and Shoot
 * buttons of the card while the card shows the turn screen of `player`.
 *
 * @returns A function that gives the records so far.
 */
const watchScreenButtons = async (page: Page, player: string): Promise<() => Promise<readonly { spinner: boolean; disabled: boolean }[]>> => {
  await page.evaluate((shownPlayer) => {
    const records: { spinner: boolean; disabled: boolean }[] = [];
    (window as unknown as { __screenButtons: typeof records }).__screenButtons = records;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="turn-player"]')?.textContent !== shownPlayer) {
        return;
      }
      const buttons = [...(document.querySelector('[data-testid="on-turn-card"]')?.querySelectorAll('button') ?? [])].filter((element) =>
        ['Pass', 'Shoot'].includes(element.textContent?.trim() ?? ''),
      );
      for (const button of buttons) {
        records.push({ spinner: button.querySelector('[data-slot="spinner"]') !== null, disabled: button.getAttribute('aria-disabled') === 'true' });
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  }, player);

  return () => page.evaluate(() => (window as unknown as { __screenButtons: { spinner: boolean; disabled: boolean }[] }).__screenButtons);
};

test('demo#8 cases 8 to 10: a bet below one blind, a 25% step below one blind and a bet above the pot are refused', async ({
  page,
}) => {
  await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Inside' });
  await expect(page.getByTestId('readout-pot')).toHaveText('1.00');

  await lowerBetTo(page, '0.00');
  await expectCardRefusal(page, 'Shoot', {
    code: '1400 BetBelowBlind',
    why: 'The bet is 0.00 DGS. The blind is 1.00 DGS.',
    fix: 'Set a bet of 1.00 DGS or more, for example with Min.',
  });

  await quickStep(page, '25%').click();
  await expect(page.getByTestId('bet-amount')).toHaveText('0.25');
  await expectCardRefusal(page, 'Shoot', {
    code: '1400 BetBelowBlind',
    why: 'The bet is 0.25 DGS. The blind is 1.00 DGS.',
    fix: 'Set a bet of 1.00 DGS or more, for example with Min.',
  });

  await quickStep(page, 'Min').click();
  await raiseBetTo(page, '2.00');
  await expectCardRefusal(page, 'Shoot', {
    code: '1401 BetAbovePot',
    why: 'The bet is 2.00 DGS. The pot is 1.00 DGS.',
    fix: 'Set a bet of 1.00 DGS or less, for example with Max.',
  });
});

test('demo#8 case 11: with different gate ranks, a bet above half the player balance is refused with 1402 and k 2', async ({
  page,
}) => {
  await seatBobOnTurn(page, { bob: '2', alice: '50', cards: 'Inside' });
  await expect(page.getByTestId('readout-balance')).toHaveText('1.00');

  await expectCardRefusal(page, 'Shoot', {
    code: '1402 BalanceTooLow',
    why: 'The bet is 1.00 DGS. A loss can cost 2× the bet: 2.00 DGS. The balance is 1.00 DGS.',
    fix: 'Set a bet of 0.50 DGS or less, for example with Max. Or deposit 1.00 DGS.',
  });
});

test('demo#8 case 12: with equal gate ranks, a bet above one third of the player balance is refused with 1402 and k 3', async ({
  page,
}) => {
  await seatBobOnTurn(page, { bob: '2', alice: '50', cards: 'Equal' });
  await expect(page.getByTestId('readout-balance')).toHaveText('1.00');

  await expectCardRefusal(page, 'Shoot', {
    code: '1402 BalanceTooLow',
    why: 'The bet is 1.00 DGS. A loss can cost 3× the bet: 3.00 DGS. The balance is 1.00 DGS.',
    fix: 'Set a bet of 0.333333333 DGS or less, for example with Max. Or deposit 2.00 DGS.',
  });
});

test('demo#8 case 13: with equal gate ranks, the choice has a value at the turn start, and the table accepts the Shoot', async ({
  page,
}) => {
  const table = await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Equal' });
  const { roundId } = await tableState(page, table);
  const choice = onTurnCard(page).getByRole('radiogroup', { name: 'High or Low' });

  await expect(choice.getByRole('radio', { checked: true })).toHaveCount(1);
  await expect(cardButton(page, 'Shoot')).toBeEnabled();
  await cardButton(page, 'Shoot').click();

  // The next rounds start with random cards, and adjacent gates add an entry at once. So the test reads the entry of the round of Bob.
  const bobEntry = page.locator(`[data-testid="history-entry"][data-round-id="${roundId}"]`);
  await expect(bobEntry).toHaveCount(1);
  const entry = (await tableState(page, table)).history.find((item) => item.roundId === roundId);
  expect(entry).toMatchObject({ player: 'Bob', kind: 'round' });
  expect(['high', 'low']).toContain(entry === undefined ? null : entry.choice);
  expect((await messageLog(page)).filter(({ op }) => op === 'Shoot').map(({ ok }) => ok)).toEqual([true]);
});

test('demo#8 case 14: High on equal kings shows a win chance of 0, and the table accepts the Shoot as a loss', async ({ page }) => {
  const table = await seatBobOnTurn(page, { bob: '50', alice: '50', cards: ['K', 'K', '5'] });
  const { roundId } = await tableState(page, table);

  await onTurnCard(page).getByRole('radio', { name: 'High' }).click();

  await expect(page.getByTestId('tile-above')).toContainText('+1.00');
  await expect(page.getByTestId('tile-above')).toContainText(/\D0\/\d+ · 0%$/);
  await cardButton(page, 'Shoot').click();

  // The next rounds start with random cards, and adjacent gates add an entry at once. So the test reads the entry of the round of Bob.
  const bobEntry = page.locator(`[data-testid="history-entry"][data-round-id="${roundId}"]`);
  await expect(bobEntry).toHaveCount(1);
  await expect(bobEntry).toHaveAttribute('data-outcome', 'lose');
  await expect(bobEntry).toHaveAttribute('data-amount', '-1.00');
});

test('demo#8 cases 15 and 18: the deadline lock disables the bet controls with a hint, and Shoot or Pass after the deadline gives 1302', async ({
  page,
}) => {
  // The maintainer is below the Timeout reserve, so that no Timeout comes.
  const table = await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Equal', console: { maintainerTon: '0.05' } });
  const { turn } = await tableState(page, table);
  const deadline = turn === null ? 0 : turn.deadline;
  expect(deadline - (await chainTime(page))).toBe(TURN_SECONDS);
  const betControls = [quickStep(page, 'Min'), quickStep(page, 'Max'), cardButton(page, '−'), cardButton(page, '+')];
  const sides = ['High', 'Low'].map((name) => onTurnCard(page).getByRole('radio', { name }));

  await tick(page, TURN_SECONDS - LOCK_SECONDS - 1);
  await Promise.all([...betControls, ...sides].map((control) => expect(control).toBeEnabled()));

  await tick(page);
  await expect(page.getByTestId('readout-deadline')).toHaveText(`${LOCK_SECONDS} s left`);
  const bet = await page.getByTestId('bet-amount').textContent();
  const choice = await Promise.all(sides.map((side) => side.getAttribute('aria-checked')));
  await [...betControls, ...sides, onTurnCard(page).getByRole('slider')].reduce(async (previous, control) => {
    await previous;
    await expectHint(page, control, DEADLINE_LOCK_HINT);
  }, Promise.resolve());
  // The locked slider looks dim: its root and its thumb have aria-disabled and an opacity below 1.
  for (const part of [onTurnCard(page).locator('[data-slot="slider"]'), onTurnCard(page).locator('[data-slot="slider-thumb"]')]) {
    await expect(part).toHaveAttribute('aria-disabled', 'true');
    expect(Number(await part.evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);
  }
  // The keys of the keyboard change neither the bet nor the choice of the locked controls.
  await onTurnCard(page).getByRole('slider').press('ArrowRight');
  await expect(page.getByTestId('bet-amount')).toHaveText(bet ?? '');
  expect(await Promise.all(sides.map((side) => side.getAttribute('aria-checked')))).toEqual(choice);
  await expect(cardButton(page, 'Shoot')).toBeEnabled();
  await expect(cardButton(page, 'Pass')).toBeEnabled();

  await tick(page, LOCK_SECONDS + 1);
  const expired = {
    code: '1302 TurnExpired',
    why: `The turn deadline was ${formatClock(deadline)}. The chain time is ${formatClock(await chainTime(page))}.`,
    fix: 'Wait for the Timeout. Then the next turn starts.',
  };
  await expect(page.getByTestId('timeout-overlay')).toBeVisible();
  await expectCardRefusal(page, 'Shoot', expired);
  await expectCardRefusal(page, 'Pass', expired);
  expect((await messageLog(page)).filter(({ op }) => op === 'Timeout')).toEqual([]);
});

/** True when the control takes the focus. A control in an inert part of the page does not. */
const takesFocus = (control: Locator): Promise<boolean> =>
  control.evaluate((element: HTMLElement) => {
    element.focus();

    return document.activeElement === element;
  });

test('demo#8 case 15: under the waiting overlay, Pass and Shoot of the expired turn take the focus, and the rest of the turn is inert', async ({ page }) => {
  await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Inside', console: { maintainerTon: '0.05' } });

  await tick(page, TURN_SECONDS + 1);

  await expect(page.getByTestId('timeout-overlay')).toContainText("Bob's turn is expired.");
  expect(await takesFocus(cardButton(page, 'Pass'))).toBe(true);
  expect(await takesFocus(cardButton(page, 'Shoot'))).toBe(true);
  // The rest of the covered turn is inert. Its controls are also disabled by the deadline lock, so the test reads the inert mark.
  const covered = [quickStep(page, 'Min'), onTurnCard(page).getByRole('slider'), page.getByTestId('readout-deadline')];
  const inert = await Promise.all(covered.map((part) => part.evaluate((element) => element.closest('[inert]') !== null)));
  expect(inert).toEqual([true, true, true]);
});

test('demo#8 case 17 (no overlay): no Timeout overlay covers a waiting adjacent-gates card, and its button stays enabled', async ({ page }) => {
  // Bob gets adjacent gates, so the adjacent-gates card waits while the next turn expires. No Timeout comes.
  await openTestTable(page, { maintainerTon: '0.05' });
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  await sendPreset(page, 'Adjacent');
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  const notice = onTurnCard(page).getByRole('button', { name: 'No move, next round' });
  await expect(notice).toBeVisible();
  expect(await takesFocus(notice)).toBe(true);

  await tick(page, TURN_SECONDS + 1);

  // The next round has gates from random(), so the turn of Alice or, after adjacent gates, of Bob expires.
  await expect(page.getByTestId('next-step')).toContainText(/^⚠ (Alice|Bob)'s turn is expired\./);
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  await expect(notice).toBeEnabled();
  expect(await takesFocus(notice)).toBe(true);
});

test('demo#8 case 16: a press of Pass while the Shoot of the same screen is pending sends nothing and gives C6', async ({ page }) => {
  const table = await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Inside' });
  // The next round deals Inside again, so that the card shows a turn after the Shoot.
  await sendPreset(page, 'Inside');
  const shown = (await tableState(page, table)).roundId;
  const start = await logLength(page);
  const states = await recordStates(page, { area: '[data-testid="on-turn-card"]', buttons: ['Shoot', 'Pass'], result: 'card-result' });

  await pressShootThenPass(page);

  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  const round = (await tableState(page, table)).roundId;
  // The card shows the next screen, so the reaction of the Pass of Bob shows in the result area of his row.
  await expect(playerRow(page, 'Bob').getByTestId('row-card-Bob')).toContainText('Pass (card)');
  await expectReaction(playerRow(page, 'Bob'), 'row-card-result-Bob', {
    code: 'C6 StaleScreen',
    why: `This screen shows round ${shown}. The chain is at round ${round}, or a Shoot or a Pass of round ${shown} waits for its result.`,
    fix: 'Read the current screen, then act again.',
  });
  await expect(page.getByTestId('card-result')).toHaveText('');
  const sent = (await messageLog(page)).slice(start).filter(({ op }) => op === 'Shoot' || op === 'Pass');
  expect(sent.map(({ from, op, ok }) => ({ from, op, ok }))).toEqual([{ from: 'Bob', op: 'Shoot', ok: true }]);
  // While the Shoot is pending, its button is disabled with a spinner, and Pass stays enabled. The
  // Shoot ends with ok on the chain (the log above). The card keeps the reaction of its last press, the Pass.
  const shootPending = { spinner: true, disabled: true };
  const passEnabled = { spinner: false, disabled: false };
  expect(states()).toContainEqual(expect.objectContaining({ result: 'sending', buttons: { Shoot: shootPending, Pass: passEnabled } }));
});

test('demo#8 case 44: a Shoot whose turn moves to the next player before the result shows its result in the row of the first player, and none on the next card', async ({
  page,
}) => {
  await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Inside' });
  // The next round deals Inside again, so that the card shows a turn after the Shoot.
  await sendPreset(page, 'Inside');
  // In simulated mode the Shoot of Bob is pending only a short time after the turn moves. The
  // observer records each state of the buttons of the card while the card shows the screen of Alice.
  const aliceScreen = await watchScreenButtons(page, 'Alice');

  await cardButton(page, 'Shoot').click();

  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('card-result')).toHaveText('');
  await expect(cardButton(page, 'Pass')).toBeEnabled();
  await expect(cardButton(page, 'Shoot')).toBeEnabled();
  // The pending Shoot of Bob belongs to his screen: no state of the screen of Alice has a spinner or a disabled button.
  const shown = await aliceScreen();
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.filter(({ spinner, disabled }) => spinner || disabled)).toEqual([]);
  await expect(playerRow(page, 'Bob').getByTestId('row-card-Bob')).toContainText('Shoot (card)');
  await settledReaction(playerRow(page, 'Bob'), 'row-card-result-Bob');
  await expect(playerRow(page, 'Alice').getByTestId('row-card-Alice')).toHaveCount(0);
});

test('demo#8 card reaction after a page change: the card of the same screen shows its reaction, and the reaction of another screen does not show', async ({ page }) => {
  const table = await seatBobOnTurn(page, { bob: '50', alice: '50', cards: 'Inside' });
  await expect(page.getByTestId('readout-pot')).toHaveText('1.00');
  await lowerBetTo(page, '0.00');
  const refusal = {
    code: '1400 BetBelowBlind',
    why: 'The bet is 0.00 DGS. The blind is 1.00 DGS.',
    fix: 'Set a bet of 1.00 DGS or more, for example with Min.',
  };
  await expectCardRefusal(page, 'Shoot', refusal);

  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await expect(page.getByTestId('next-step')).toHaveCount(0);
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, table);

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expectReaction(page, 'card-result', refusal);
  await expect(playerRow(page, 'Bob').getByTestId('row-card-Bob')).toHaveCount(0);

  // The turn moves to Alice. Her screen has another key, so her card shows no reaction of Bob.
  await sendPreset(page, 'Inside');
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('card-result')).toHaveText('');
});

test('demo#8 case 17: the button of an adjacent-gates card after the chain moved on sends no message and shows the next screen', async ({
  page,
}) => {
  const table = await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  await sendPreset(page, 'Adjacent');
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await expect(onTurnCard(page).getByRole('button', { name: 'No move, next round' })).toBeVisible();

  // The adjacent-gates card waits with no click, and the chain time runs to the Timeout of the next turn.
  await tick(page, TURN_SECONDS + 1);
  await expect
    .poll(async () => (await tableState(page, table)).history.some(({ outcome }) => outcome === 'timeout'))
    .toBe(true);
  await expect(page.getByTestId('lag-line')).toBeVisible();
  // Before the click, no Timeout overlay covers the card, and its button is enabled.
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  await expect(onTurnCard(page).getByRole('button', { name: 'No move, next round' })).toBeEnabled();
  const sent = await logLength(page);
  const timedOut = page.getByTestId('timeout-overlay').filter({ hasText: 'has timed out' });

  const clicked = await clickScreensUntil(page, timedOut);

  expect(clicked[0]).toBe('No move, next round');
  expect(clicked).not.toContain('Timed out, next round');
  await expect(timedOut).toBeVisible();
  expect(await logLength(page)).toBe(sent);
});

test('demo#8 case 19: each quick step above the max bet is disabled, and its hint shows the step, its amount and the max bet', async ({
  page,
}) => {
  await seatBobOnTurn(page, { bob: '50', alice: '1.5', cards: 'Inside' });
  // Inside again for the turn of Alice, so that her round has a turn.
  await sendPreset(page, 'Inside');
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('readout-pot')).toHaveText('2.00');
  await expect(page.getByTestId('readout-balance')).toHaveText('0.50');
  const steps = [
    ['Min', '1.00'],
    ['25%', '0.50'],
    ['50%', '1.00'],
    ['75%', '1.50'],
  ] as const;

  await steps.reduce(async (previous, [label, amount]) => {
    await previous;
    await expectHint(
      page,
      quickStep(page, label),
      `${label} is ${amount} DGS, above the max bet of 0.25 DGS. A larger pot or a larger balance raises the max bet.`,
    );
  }, Promise.resolve());
  await expect(quickStep(page, 'Max')).toBeEnabled();
  // A key press on a disabled quick step leaves the bet as it is.
  const bet = await page.getByTestId('bet-amount').textContent();
  await quickStep(page, '75%').press('Enter');
  await expect(page.getByTestId('bet-amount')).toHaveText(bet ?? '');
});
