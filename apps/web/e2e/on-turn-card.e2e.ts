import { tick } from './support/console';
import { cardButton, cardShoot, equalGatesForAlice, onTurnCard, quickStep, raiseBetTo } from './support/scenarios';
import { openTestTable, seatTwo } from './support/table';
import { expect, test } from './support/test';

const QUICK_LABELS = ['Min', '25%', '50%', '75%', 'Max'] as const;

test('demo#1 the deadline lock disables the bet controls 2 s before the deadline', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8] });
  const card = onTurnCard(page);
  const betControls = [
    ...QUICK_LABELS.map((label) => quickStep(page, label)),
    cardButton(page, '−'),
    cardButton(page, '+'),
    card.getByRole('slider'),
  ];

  await tick(page, 27);

  await expect(page.getByTestId('readout-deadline')).toHaveText('3 s left');
  await Promise.all(betControls.map((control) => expect(control).toBeEnabled()));

  await tick(page, 1);

  await expect(page.getByTestId('readout-deadline')).toHaveText('2 s left');
  await Promise.all(betControls.map((control) => expect(control).toBeDisabled()));
  await expect(cardButton(page, 'Pass')).toBeEnabled();
  await expect(cardButton(page, 'Shoot')).toBeEnabled();
});

test('demo#1 equal gates select a side and limit the max bet to 2 blinds', async ({ page }) => {
  await equalGatesForAlice(page);

  await expect(onTurnCard(page).getByRole('radiogroup', { name: 'High or Low' })).toBeVisible();
  await expect(onTurnCard(page).getByRole('radio', { name: 'High' })).toBeChecked();
  await expect(cardButton(page, 'Shoot')).toBeEnabled();
  await expect(page.getByTestId('readout-pot')).toHaveText('10.00');
  await expect(page.getByTestId('readout-balance')).toHaveText('6.00');
  await expect(quickStep(page, 'Max')).toBeEnabled();
  await expect(quickStep(page, 'Max')).toContainText('2.00');
  await Promise.all(
    (['25%', '50%', '75%'] as const).map((label) => expect(quickStep(page, label)).toBeDisabled()),
  );
});

test('round#4 a bet above the max bet goes to the table, and the table refuses it', async ({ page }) => {
  await equalGatesForAlice(page);

  await raiseBetTo(page, '3.00');
  await cardShoot(page);

  await expect(page.getByTestId('card-result')).toHaveText('1402 BalanceTooLow');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
});

test('round#3 the tiles of equal gates show the outcomes of High', async ({ page }) => {
  await equalGatesForAlice(page);

  await quickStep(page, 'Max').click();

  await expect(page.getByTestId('bet-amount')).toHaveText('2.00');
  await expect(page.getByTestId('tile-above')).toContainText('+2.00');
  await expect(page.getByTestId('tile-below')).toContainText('−2.00');
  await expect(page.getByTestId('tile-same')).toContainText('−6.00');
  await expect(page.getByTestId('tile-above')).toContainText('23/42 · 55%');
});

test('demo#8 the card reaction stays until the next action of the card, and when the turn moves the reaction shows in the row of its player, not on the card of the next player', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });
  await raiseBetTo(page, '5.00');
  await cardShoot(page);
  await expect(page.getByTestId('card-result')).toHaveText('1401 BetAbovePot');

  await cardButton(page, 'Pass').click();

  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('card-result')).toHaveText('');
  await expect(page.getByTestId('row-result-Bob')).toHaveText('ok');
});
