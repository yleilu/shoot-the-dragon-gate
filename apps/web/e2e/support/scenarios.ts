import { expect, type Locator, type Page } from '@playwright/test';
import { setNextCards } from './console';
import { deposit, openTestTable, rowAction } from './table';

/** The on-turn card of the table page. */
export const onTurnCard = (page: Page): Locator => page.getByTestId('on-turn-card');

/** A button of the quick strip of the on-turn card, found by its step label. */
export const quickStep = (page: Page, label: 'Min' | '25%' | '50%' | '75%' | 'Max'): Locator =>
  onTurnCard(page).getByRole('button', { name: new RegExp(`^${label}`) });

/** A button of the on-turn card, found by its exact name. */
export const cardButton = (page: Page, name: '−' | '+' | 'Pass' | 'Shoot'): Locator =>
  onTurnCard(page).getByRole('button', { name, exact: true });

/** True when the control takes the focus. A control in an inert part of the page does not. */
export const takesFocus = (control: Locator): Promise<boolean> =>
  control.evaluate((element: HTMLElement) => {
    element.focus();

    return document.activeElement === element;
  });

// A bound for `raiseBetTo` and `lowerBetTo`: no scenario bet is more than 20 blinds from the
// start bet. Provisional, not measured.
const MAX_PRESSES = 20;

/** Presses `button` on the on-turn card until the bet amount shows `amount`. */
const pressBetTo = async (page: Page, button: '−' | '+', amount: string): Promise<void> => {
  const press = async (presses: number): Promise<void> => {
    const shown = await page.getByTestId('bet-amount').textContent();
    if (shown === amount) {
      return;
    }
    if (presses === 0) {
      throw new Error(`The bet amount is ${shown}, not ${amount}, after the presses of "${button}"`);
    }
    const before = shown;
    await cardButton(page, button).click();
    await expect(page.getByTestId('bet-amount')).not.toHaveText(before ?? '');

    await press(presses - 1);
  };

  await press(MAX_PRESSES);
};

/** Presses "+" on the on-turn card until the bet amount shows `amount`. */
export const raiseBetTo = (page: Page, amount: string): Promise<void> => pressBetTo(page, '+', amount);

/** Presses "−" on the on-turn card until the bet amount shows `amount`. */
export const lowerBetTo = (page: Page, amount: string): Promise<void> => pressBetTo(page, '−', amount);

/**
 * Clicks Shoot on the on-turn card and waits for the result of that Shoot: a new history entry
 * when the round ends, or a refusal on the card. The card shows "sending" until the result, and a
 * card with a waiting screen after the round shows no reaction.
 */
export const cardShoot = async (page: Page): Promise<void> => {
  const entries = page.getByTestId('history-entry');
  const before = await entries.count();
  await cardButton(page, 'Shoot').click();
  await expect
    .poll(async () => {
      const shown = (await page.getByTestId('card-result').allTextContents()).join('');

      return (await entries.count()) > before || (shown !== '' && shown !== 'sending' && shown !== 'ok');
    })
    .toBe(true);
};

/**
 * Plays the rounds that put Alice on turn with equal gates (6♠ 6♥), and returns the table address.
 * Bob deposits 100 and Alice 7. Bob shoots 1 on 3♠ 9♠ and hits the post 9♥ (pot 3). Alice passes
 * on 2♠ 10♠ after her blind (pot 4, balance 6). Bob shoots 3 on 4♠ J♠ and hits the post J♥
 * (pot 10). The queue holds each card that the scenario draws (principle 5).
 *
 * @param page - The page of the test.
 * @returns The raw address of the test table.
 */
export const equalGatesForAlice = async (page: Page): Promise<string> => {
  const table = await openTestTable(page);
  await deposit(page, 'Bob', '100');
  await deposit(page, 'Alice', '7');
  expect(await setNextCards(page, table, [2, 8, 21, 1, 9, 3, 10, 23, 5, 18])).toEqual({ ok: true });
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');

  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await cardShoot(page);
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('readout-pot')).toHaveText('4.00');
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await raiseBetTo(page, '3.00');
  await cardShoot(page);
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', '18');

  return table;
};
