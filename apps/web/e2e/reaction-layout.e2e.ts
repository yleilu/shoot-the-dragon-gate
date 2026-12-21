import type { Locator, Page } from '@playwright/test';
import { openConsole } from './support/console';
import { openTable, openTablePage } from './support/lobby';
import { nextCardsButton } from './support/next-cards';
import { expectReaction, openMoveDgs, settledReaction } from './support/reaction';
import { deposit, openTestTable, playerRow, rowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Reactions*, *Reaction layout*: a reaction of any length never moves the other parts of
// its row or its form. The check runs at a page width of 1280 px.
const VIEWPORT = { width: 1280, height: 720 };

const ROW_ACTIONS = ['Join', 'Leave', 'Shoot', 'Pass'] as const;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error(`${locator.toString()} has no box`);
  }

  return box;
};

/** Gives the box of the balance readout, the Move DGS button group and each action button of the row of `name`. */
const partsOf = async (page: Page, name: string): Promise<Readonly<Record<string, Box>>> => {
  const row = playerRow(page, name);
  const parts: readonly (readonly [string, Locator])[] = [
    ['readout', page.getByTestId(`balance-readout-${name}`)],
    ['move', row.getByRole('group', { name: 'Move DGS' })],
    ...ROW_ACTIONS.map((action) => [action, row.getByRole('button', { name: action, exact: true })] as const),
  ];
  const boxes = await Promise.all(parts.map(async ([part, locator]) => [part, await boxOf(locator)] as const));

  return Object.fromEntries(boxes);
};

/** Gives the left edge of each part of `partsOf`, to compare the columns of two rows. */
const columnsOf = async (page: Page, name: string): Promise<Readonly<Record<string, number>>> =>
  Object.fromEntries(Object.entries(await partsOf(page, name)).map(([part, { x }]) => [part, x]));

/** Gives the box of each part of the row of `name` that is not the result area. */
const rowPartsOf = async (page: Page, name: string): Promise<Readonly<Record<string, Box>>> => {
  const row = playerRow(page, name);
  const avatar = row.locator('[aria-hidden="true"]').first();
  const label = row.getByText(name, { exact: true });

  return { ...(await partsOf(page, name)), avatar: await boxOf(avatar), name: await boxOf(label) };
};

test.use({ viewport: VIEWPORT });

test('demo#8 a long refusal and balances of different lengths move no part of the rows, and the refusal stays inside its row', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Alice', '5');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('seated-row-Alice')).toBeVisible();
  // Balances of different digit counts, up to 9 decimals, through the popovers of the rows.
  await deposit(page, 'Carol', '0.999999999');
  await deposit(page, 'Erin', '200');
  await expect(page.getByTestId('wallet-balance-Carol')).toHaveText('199.000000001');
  await expect(page.getByTestId('table-balance-Carol')).toHaveText('0.999999999');
  await expect(page.getByTestId('wallet-balance-Carol')).toHaveAttribute('title', '199.000000001');
  await expect(page.getByTestId('wallet-balance-Erin')).toHaveText('0.00');
  await expect(page.getByTestId('table-balance-Erin')).toHaveText('200.00');
  const before = await rowPartsOf(page, 'Dave');

  await rowAction(page, 'Dave', 'Join');

  await expectReaction(page, 'row-result-Dave', {
    code: '1203 JoinBelowBlind',
    why: 'The table balance of Dave is 0.00 DGS. A Join needs one blind: 1.00 DGS.',
    fix: 'Deposit 1.00 DGS or more, then press Join.',
  });
  expect(await rowPartsOf(page, 'Dave')).toEqual(before);
  const dave = await columnsOf(page, 'Dave');
  // Bob has no reaction. Alice is seated, with the short reaction "ok". Carol and Erin have
  // balances with other digit counts.
  for (const other of ['Bob', 'Alice', 'Carol', 'Erin']) {
    expect(await columnsOf(page, other), other).toEqual(dave);
  }
  // In a row with no reaction, the avatar and the buttons share one centre line.
  const centre = ({ y, height }: Box): number => y + height / 2;
  const bob = await rowPartsOf(page, 'Bob');
  expect(centre(bob.avatar)).toBe(centre(bob.Join));
  expect(centre(bob.move)).toBe(centre(bob.Join));

  const row = await boxOf(playerRow(page, 'Dave'));
  const lines = await Promise.all(['row-result-Dave', 'row-result-Dave-why', 'row-result-Dave-fix'].map((id) => boxOf(page.getByTestId(id))));
  for (const line of lines) {
    expect(line.x + line.width).toBeLessThanOrEqual(row.x + row.width);
    expect(line.y + line.height).toBeLessThanOrEqual(row.y + row.height);
  }
});

test('demo#8 a refused open shows TableOpenRefused, the mark, the code and its name on one line, with the why line below', async ({
  page,
}) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');
  await form.getByLabel('Blind (DGS)').fill('0');

  await openTable(page);

  await settledReaction(form, 'open-result');
  await expectReaction(form, 'open-result', {
    code: '1005 BlindZero',
    why: 'The blind is 0. A bet of 0 is never legal, so the blind must be more than 0.',
    fix: 'Set a blind above 0.',
  });
  const label = await boxOf(form.getByText('TableOpenRefused', { exact: false }));
  const head = await boxOf(form.getByTestId('open-result'));
  const why = await boxOf(form.getByTestId('open-result-why'));
  expect(head.y).toBe(label.y);
  expect(head.height).toBe(label.height);
  expect(head.x).toBeGreaterThan(label.x);
  expect(why.y).toBeGreaterThanOrEqual(head.y + head.height);
});

test('demo#8 an amount longer than the amount slot shows shortened, and the title of its number holds the full amount', async ({
  page,
}) => {
  // 99 presses of "+100 DGS" raise the wallet of Bob from 200 to 10100 DGS. A deposit of 1 unit
  // then gives an amount of 15 characters: 10099.999999999.
  const FAUCET_PRESSES = 99;
  await openConsole(page);
  const wallet = page.getByTestId('wallet-dgs-Bob');
  const faucet = page.getByTestId('wallet-row-Bob').getByRole('button', { name: '+100 DGS' });
  for (let press = 1; press <= FAUCET_PRESSES; press += 1) {
    await faucet.click();
    await expect(wallet).toHaveText(`${200 + press * 100}.00`);
  }
  await openTablePage(page, 'Test table');
  await deposit(page, 'Bob', '0.000000001');
  const readout = page.getByTestId('balance-readout-Bob');
  const trigger = page.getByTestId('wallet-balance-Bob');

  await expect(trigger).toHaveText('10099.999999999');
  await expect(trigger).toHaveAttribute('title', '10099.999999999');
  const slot = trigger;
  const { scrollWidth, clientWidth } = await slot.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(scrollWidth).toBeGreaterThan(clientWidth);
  // The slot clips the amount and ends it with an ellipsis, so no text spills past the slot.
  expect(await slot.evaluate((element) => [getComputedStyle(element).overflowX, getComputedStyle(element).textOverflow])).toEqual([
    'hidden',
    'ellipsis',
  ]);
  expect((await boxOf(readout)).width).toBe((await boxOf(page.getByTestId('balance-readout-Dave'))).width);
});

/** Gives the value of `aria-live` of the nearest region of the reaction with the `data-testid` `testId`. */
const liveOf = (scope: Page | Locator, testId: string): Promise<string | null> =>
  scope.getByTestId(testId).evaluate((line) => line.closest('[aria-live]')?.getAttribute('aria-live') ?? null);

test('demo#8 live regions: each reaction area is a polite live region, before and after its reaction', async ({ page }) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');
  expect(await liveOf(form, 'open-result')).toBe('polite');
  await form.getByLabel('Blind (DGS)').fill('0');
  await openTable(page);
  await settledReaction(form, 'open-result');
  expect(await liveOf(form, 'open-result')).toBe('polite');

  await openTestTable(page);
  expect(await liveOf(page, 'row-result-Dave')).toBe('polite');
  await openMoveDgs(page, 'Dave', 'Deposit');
  expect(await liveOf(page, 'popover-result')).toBe('polite');
  await page.keyboard.press('Escape');
  await rowAction(page, 'Dave', 'Join');
  await settledReaction(page, 'row-result-Dave');
  expect(await liveOf(page, 'row-result-Dave')).toBe('polite');

  await nextCardsButton(page).click();
  expect(await liveOf(page, 'next-cards-message')).toBe('polite');
});
