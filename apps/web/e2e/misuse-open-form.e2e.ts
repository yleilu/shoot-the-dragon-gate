import type { Page } from '@playwright/test';
import { OPEN_BOUNCE_WINDOW_S } from '../src/chain/simulated/open-window';
import { formatClock } from '../src/game/format';
import { openConsole, START_TIME } from './support/console';
import { openButton, openTable, openTablePage, setStepper, stepper, tableRows } from './support/lobby';
import { expectHint, expectReaction, settledReaction } from './support/reaction';
import type { ExpectedReaction } from './support/reaction';
import { expect, test } from './support/test';

// demo.md *Misuse cases* 30 to 37 and 42: the Open a table form. The lobby checks each value.

interface FormValues {
  readonly deckCount?: number;
  readonly minPlayers?: number;
  readonly maxSeats?: number;
  readonly blind?: string;
}

const DEFAULTS = { deckCount: 1, minPlayers: 2, maxSeats: 6, blind: '1' } as const;

const STEPPERS = [
  ['Deck count', 'deckCount', 0, 16],
  ['Min players', 'minPlayers', 1, 11],
  ['Max seats', 'maxSeats', 1, 11],
] as const;

/** Sets the form values, presses the open button and checks the refusal in the result line and the open log. */
const expectOpenRefusal = async (page: Page, values: FormValues, expected: ExpectedReaction): Promise<void> => {
  const form = page.getByTestId('open-form');
  const { blind, ...counts } = { ...DEFAULTS, ...values };
  await form.getByLabel('Blind (DGS)').fill(blind);
  await STEPPERS.reduce(async (previous, [label, key]) => {
    await previous;
    await setStepper(page, label, counts[key]);
  }, Promise.resolve());
  const logRows = page.getByTestId('open-log').locator('[data-query-id]');
  const sent = await logRows.count();

  await openTable(page);

  await settledReaction(form, 'open-result');
  await expectReaction(form, 'open-result', expected);
  await expect(form).toContainText('TableOpenRefused ·');
  await expect(logRows).toHaveCount(sent + 1);
  await expect(logRows.first().locator('td').last()).toHaveText(expected.code);
  await expect(tableRows(page)).toHaveCount(1);
};

const deckCount = (value: number): ExpectedReaction => ({
  code: '1000 DeckCount',
  why: `The deck count is ${value}. The lobby accepts 1 to 15.`,
  fix: 'Set the deck count to a value from 1 to 15.',
});

test('demo#8 cases 30 and 36: deck count 0, deck count 16 and two bad values are refused with 1000', async ({ page }) => {
  await openConsole(page);

  await expectOpenRefusal(page, { deckCount: 0 }, deckCount(0));
  await expectOpenRefusal(page, { deckCount: 16 }, deckCount(16));
  await expectOpenRefusal(page, { deckCount: 0, minPlayers: 1 }, deckCount(0));
});

test('demo#8 cases 31 to 34: min players 1, max seats 11, min above max and blind 0 are refused with the code of the lobby', async ({
  page,
}) => {
  await openConsole(page);

  await expectOpenRefusal(page, { minPlayers: 1 }, {
    code: '1001 MinPlayers',
    why: 'Min players is 1. The lobby accepts 2 or more.',
    fix: 'Set min players to 2 or more.',
  });
  await expectOpenRefusal(page, { maxSeats: 11 }, {
    code: '1002 MaxSeats',
    why: 'Max seats is 11. The lobby accepts 10 or fewer.',
    fix: 'Set max seats to 10 or fewer.',
  });
  await expectOpenRefusal(page, { minPlayers: 5, maxSeats: 4 }, {
    code: '1003 MinAboveMax',
    why: 'Min players 5 is more than max seats 4.',
    fix: 'Set min players to 4 or less, or set more max seats.',
  });
  await expectOpenRefusal(page, { blind: '0' }, {
    code: '1005 BlindZero',
    why: 'The blind is 0. A bet of 0 is never legal, so the blind must be more than 0.',
    fix: 'Set a blind above 0.',
  });
});

test('demo#8 the reaction of a refused open stays in the result line after a visit to a table page', async ({ page }) => {
  await openConsole(page);
  const refused = deckCount(0);
  await expectOpenRefusal(page, { deckCount: 0 }, refused);
  const form = page.getByTestId('open-form');

  await openTablePage(page, 'Test table');
  await page.getByRole('link', { name: 'Lobby' }).first().click();

  await expectReaction(form, 'open-result', refused);
  await expect(form).toContainText('TableOpenRefused ·');
});

test('demo#8 a console refusal of the blind field stays in the result line after a visit to a table page', async ({ page }) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');
  const refused = { code: 'C2 NegativeAmount', why: '"-5" is less than 0.', fix: 'Type an amount of 0 or more.' };
  await form.getByLabel('Blind (DGS)').fill('-5');
  await openTable(page);
  await expectReaction(form, 'open-result', refused);

  await openTablePage(page, 'Test table');
  await page.getByRole('link', { name: 'Lobby' }).first().click();

  await expectReaction(form, 'open-result', refused);
});

test('demo#8 case 35: the turn time offers only 5 s, 15 s, 30 s and 60 s', async ({ page }) => {
  await openConsole(page);

  await expect(page.getByTestId('open-form').getByRole('group', { name: 'Turn time' }).getByRole('button')).toHaveText([
    '5 s',
    '15 s',
    '30 s',
    '60 s',
  ]);
});

test('demo#8 case 37: each stepper button at the end of its range is disabled, and its hint shows the label and the value', async ({
  page,
}) => {
  await openConsole(page);

  await STEPPERS.reduce(async (previous, [label, , min, max]) => {
    await previous;
    await setStepper(page, label, min);
    await expectHint(
      page,
      stepper(page, label).getByRole('button', { name: 'Decrease' }),
      `${label} stops at ${min}, one step outside the values that the lobby accepts. Press the other button of the stepper.`,
    );
    await expect(stepper(page, label).locator('output')).toHaveText(String(min));
    await setStepper(page, label, max);
    await expectHint(
      page,
      stepper(page, label).getByRole('button', { name: 'Increase' }),
      `${label} stops at ${max}, one step outside the values that the lobby accepts. Press the other button of the stepper.`,
    );
    await expect(stepper(page, label).locator('output')).toHaveText(String(max));
  }, Promise.resolve());
});

test('demo#8 the open button is disabled while an open waits for the reply of the lobby', async ({ page }) => {
  await openConsole(page);
  // The pointer rests on the enabled button: no hint shows.
  await openButton(page).hover();
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  // The click and the read run in one task of the page, before the lobby replies. The hint with the
  // expiry time shows in case 42: here the lobby replies before the expiry time is known.
  const disabled = await openButton(page).evaluate(async (button: HTMLButtonElement) => {
    button.click();
    await Promise.resolve();

    return button.getAttribute('aria-disabled') === 'true';
  });

  expect(disabled).toBe(true);
  await expect(page.getByTestId('open-result')).toHaveText('Table #0 is open');
  await expect(openButton(page)).toBeEnabled();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});

test('demo#8 case 42: an open with no reply shows C8 OpenNoReply after the expiry time, and the open button is enabled again', async ({
  page,
}) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');
  const logRows = page.getByTestId('open-log').locator('[data-query-id]');
  const chainTimeControl = page.getByTestId('test-controls').getByRole('group', { name: 'Chain time' });
  // The fake clock stands still, so the lobby transaction of the open runs at the start time.
  const expiry = formatClock(START_TIME.getTime() / 1e3 + OPEN_BOUNCE_WINDOW_S);
  const noReply: ExpectedReaction = {
    code: 'C8 OpenNoReply',
    why: `The lobby got no reply from the table before the open expired at ${expiry}. The table may stay without its jetton wallet.`,
    fix: 'Open a new table.',
  };
  const waitHint = `An open waits for the reply of the lobby. The reply enables the button. With no reply, the expiry of the open at ${expiry} enables it.`;
  // The one write of a browser test to the test handle (demo.md *Terms*, *Test handle*).
  await page.evaluate(() => {
    window.__stdgSim.stopOpenReplies();
  });

  await openTable(page);

  await expectHint(page, openButton(page), waitHint);
  await expect(form.getByTestId('open-result')).toHaveText('sending');
  await expect(logRows).toHaveCount(0);

  // At the expiry time the open still waits. One second later it expires.
  await openTablePage(page, 'Test table');
  await chainTimeControl.getByRole('button', { name: '+1 d', exact: true }).click();
  await expect(page.getByTestId('time-offset')).toHaveText(String(OPEN_BOUNCE_WINDOW_S));
  await page.getByRole('link', { name: 'Lobby' }).first().click();
  await expectHint(page, openButton(page), waitHint);
  await openTablePage(page, 'Test table');
  await chainTimeControl.getByRole('button', { name: '+10 s', exact: true }).click();
  await page.getByRole('link', { name: 'Lobby' }).first().click();

  await expectReaction(form, 'open-result', noReply);
  // The lobby sent no message, so the result line has no TableOpenRefused and no separator.
  await expect(form.getByTestId('open-result').locator('xpath=..')).toHaveText(`⚠ ${noReply.code}`);
  await expect(logRows).toHaveCount(1);
  await expect(logRows.first().locator('td').last()).toHaveText(noReply.code);
  await expect(openButton(page)).toBeEnabled();
});
