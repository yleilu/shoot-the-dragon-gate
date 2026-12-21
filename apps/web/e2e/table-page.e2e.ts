import { chainTime, setNextCards, walletTon } from './support/console';
import { formatTon } from '../src/game/format';
import { cardButton } from './support/scenarios';
import { deposit, openTestTable, playerRow, rowAction, seatTwo, tableOfPage } from './support/table';
import { expect, test } from './support/test';

const PLAYERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;

// Bob is on turn with the gates 3♠ and 9♠ (card values 2 and 8).
const BOB_FIRST = { first: 'Bob', second: 'Alice', queue: [2, 8] } as const;

test('demo#1 a table page shows the player rows with each action and the status bar', async ({ page }) => {
  await openTestTable(page);
  const startTime = await chainTime(page);

  await expect(page.locator('[data-testid^="bench-row-"]')).toHaveCount(PLAYERS.length);
  await Promise.all(
    PLAYERS.flatMap((name) => [
      expect(page.getByTestId(`seat-button-${name}`)).toHaveText('Join'),
      expect(playerRow(page, name).getByRole('button', { name: /^(Shoot|Pass|Leave)$/ })).toHaveCount(0),
      expect(page.getByTestId(`balance-readout-${name}`)).toHaveText(/^TON \d+\.\d{2} · Wallet \d+\.\d+ DGS → Table \d+\.\d+ DGS$/),
      expect(page.getByTestId(`balance-readout-${name}`).getByRole('button')).toHaveCount(0),
      expect(playerRow(page, name).getByRole('group', { name: 'Move DGS' }).getByRole('button')).toHaveText(['Deposit', 'Withdraw']),
    ]),
  );

  const seatBoxes = await Promise.all(PLAYERS.map((name) => page.getByTestId(`seat-button-${name}`).boundingBox()));
  expect(seatBoxes.map((box) => box?.width)).toEqual(PLAYERS.map(() => 80));
  expect(new Set(seatBoxes.map((box) => box?.x)).size).toBe(1);

  await page.getByTestId('move-withdraw-Alice').click();
  const direction = page.getByRole('dialog').getByRole('radiogroup', { name: 'Direction' });
  await expect(direction.getByRole('radio')).toHaveText([/Deposit/, /Withdraw/]);
  await expect(direction.getByRole('radio', { name: 'Withdraw' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await expect(page.getByTestId('status-bar')).toBeVisible();
  expect(await chainTime(page)).toBe(startTime);
});

test('demo#1 a seated row shows Leave in the seat button, with the width and the column of the bench rows', async ({ page }) => {
  await openTestTable(page);
  const bench = await page.getByTestId('seat-button-Bob').boundingBox();
  await deposit(page, 'Alice', '1');

  await rowAction(page, 'Alice', 'Join');

  await expect(page.getByTestId('seat-button-Alice')).toHaveText('Leave');
  await expect(playerRow(page, 'Alice').getByRole('button', { name: /^(Join|Shoot|Pass)$/ })).toHaveCount(0);
  const seated = await page.getByTestId('seat-button-Alice').boundingBox();
  expect([seated?.x, seated?.width]).toEqual([bench?.x, 80]);
});

test('demo#1 a player row shows the TON balance', async ({ page }) => {
  await openTestTable(page);
  const tonOf = async (name: string): Promise<string> => formatTon(BigInt((await walletTon(page, name)) ?? '0'), 2);

  await Promise.all(
    PLAYERS.map(async (name) => {
      const readout = page.getByTestId(`balance-readout-${name}`);
      await expect(readout.getByTestId(`ton-balance-${name}`)).toHaveText(await tonOf(name));
      await expect(readout).toHaveText(/^TON /);
      await expect(readout).not.toContainText('⚠');
      await expect(readout.locator('[data-hint]:not([data-hint=""])')).toHaveCount(0);
    }),
  );

  await deposit(page, 'Alice', '1');
  await rowAction(page, 'Alice', 'Join');

  const after = await tonOf('Alice');
  await expect(page.getByTestId('ton-balance-Alice')).toHaveText(after);
});

test('table-flow#1 a Join seats the player and a Leave removes the seat', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Alice', '1');

  await rowAction(page, 'Alice', 'Join');

  await expect(page.getByTestId('seated-row-Alice')).toBeVisible();
  await expect(page.getByTestId('bench-row-Alice')).toHaveCount(0);

  await rowAction(page, 'Alice', 'Leave');

  await expect(page.getByTestId('bench-row-Alice')).toBeVisible();
  await expect(page.getByTestId('seated-row-Alice')).toHaveCount(0);

  await seatTwo(page, BOB_FIRST);

  await expect(page.locator('[data-testid^="seated-row-"]')).toHaveText([/Bob/, /Alice/]);
});

test('demo#1 the round area shows the round of the player on turn', async ({ page }) => {
  await openTestTable(page);

  await seatTwo(page, BOB_FIRST);

  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', '2');
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', '8');
  await expect(page.getByTestId('hit-card')).toHaveAttribute('data-value', '');
  await expect(page.getByTestId('pot-number')).toHaveText('1');
  await expect(page.getByTestId('pot-size')).toHaveText('1.00');
  await expect(page.getByTestId('pot-paid')).toHaveText('1 / 2');
  await expect(page.getByTestId('seat-ring').locator('[data-testid^="ring-seat-"]').first()).toHaveAttribute(
    'data-testid',
    'ring-seat-Bob',
  );

  await page.getByTestId('ring-seat-Bob').hover();

  await expect(page.getByTestId('ring-detail-Bob')).toBeVisible();
  await expect(page.getByTestId('ring-detail-Bob')).toContainText('paid');

  await page.getByTestId('pot-size').hover();

  await expect(page.getByTestId('ring-detail-Bob')).toHaveCount(0);
  await expect(page.getByTestId('next-step')).toContainText('Shoot or Pass for Bob');
});

test('demo#1 a refused row action shows the exit code', async ({ page }) => {
  await openTestTable(page);

  await rowAction(page, 'Alice', 'Join');

  await expect(page.getByTestId('row-result-Alice')).toHaveText('1203 JoinBelowBlind');
});

test('demo#1 the seat ring keeps its places', async ({ page }) => {
  await openTestTable(page);
  const table = await tableOfPage(page);
  const seats = page.getByTestId('seat-ring').locator('[data-testid^="ring-seat-"]');
  const placeOf = (name: string) => page.getByTestId(`ring-seat-${name}`).getAttribute('style');
  const outlined = (name: string) =>
    page.getByTestId(`ring-seat-${name}`).locator('div.shadow-\\[0_0_0_2px_var\\(--panel\\)\\,0_0_0_4px_var\\(--acc\\)\\]');
  expect(await setNextCards(page, table, [2, 8, 3, 9, 4, 10, 5, 11])).toEqual({ ok: true });
  for (const name of ['Alice', 'Bob', 'Carol']) {
    await deposit(page, name, '50');
    await rowAction(page, name, 'Join');
    await expect(page.getByTestId(`seated-row-${name}`)).toBeVisible();
  }
  const places = [await placeOf('Alice'), await placeOf('Bob'), await placeOf('Carol')];
  expect(new Set(places).size).toBe(3);
  await expect(page.getByTestId('seat-ring')).toHaveAccessibleName('Seats in seat order');
  await expect(page.getByText(/^seated · min \d+$/)).toBeVisible();

  for (const onTurn of ['Alice', 'Bob', 'Carol']) {
    await expect(page.getByTestId('turn-player')).toHaveText(onTurn);
    await expect(seats.first()).toHaveAttribute('data-testid', 'ring-seat-Alice');
    await expect(outlined(onTurn)).toHaveCount(1);
    await expect(page.locator('[data-testid^="ring-seat-"] div.shadow-\\[0_0_0_2px_var\\(--panel\\)\\,0_0_0_4px_var\\(--acc\\)\\]')).toHaveCount(1);
    expect([await placeOf('Alice'), await placeOf('Bob'), await placeOf('Carol')]).toEqual(places);
    await cardButton(page, 'Pass').click();
  }

  await deposit(page, 'Dave', '50');
  await rowAction(page, 'Dave', 'Join');
  await expect(seats).toHaveCount(4);
  await expect(seats.first()).toHaveAttribute('data-testid', 'ring-seat-Alice');
  expect(await seats.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')))).toEqual([
    'ring-seat-Alice',
    'ring-seat-Bob',
    'ring-seat-Carol',
    'ring-seat-Dave',
  ]);
});
