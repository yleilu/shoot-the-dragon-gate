import type { Locator, Page } from '@playwright/test';
import { rankOf } from '../src/game/cards';
import { setNextCards } from './support/console';
import {
  closeNextCards,
  lastSetNextCards,
  nextCardsButton,
  openNextCards,
  selectRank,
  sendFromPopover,
} from './support/next-cards';
import type { Preset } from './support/next-cards';
import { cardShoot, onTurnCard } from './support/scenarios';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

interface PresetCase {
  readonly preset: Preset;
  /** The rank index (A = 0) of each gate. */
  readonly gates: readonly [number, number];
  readonly result: string;
  /** The card value of the hit card that the preset sends, or `null` with adjacent gates. */
  readonly hitValue: number | null;
}

const PRESETS: readonly PresetCase[] = [
  { preset: 'Inside', gates: [2, 8], result: 'win 1×', hitValue: 4 },
  { preset: 'Post', gates: [2, 8], result: 'lose 2×', hitValue: 21 },
  { preset: 'Equal', gates: [5, 5], result: 'High: win 1× · Low: lose 1×', hitValue: 7 },
  { preset: 'Adjacent', gates: [4, 5], result: 'no move', hitValue: null },
];

const firstRound = (page: Page): Locator =>
  page.locator('[data-testid="history-entry"][data-round-id="1"]');

const rankOfCard = async (page: Page, testId: string): Promise<number> =>
  rankOf(Number(await page.getByTestId(testId).getAttribute('data-value')));

/** Opens the test table and deposits 50 DGS for Bob and for Alice. Returns the table address. */
const openWithDeposits = async (page: Page): Promise<string> => {
  const table = await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');

  return table;
};

const joinBobThenAlice = async (page: Page): Promise<void> => {
  await rowAction(page, 'Bob', 'Join');
  await expect(page.getByTestId('seated-row-Bob')).toBeVisible();
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('seated-row-Alice')).toBeVisible();
};

const queueStatus = async (page: Page): Promise<Locator> =>
  (await openNextCards(page)).getByTestId('queue-status');

PRESETS.forEach(({ preset, gates, result, hitValue }) => {
  test(`demo#4 each preset deals its ranks in the next round: ${preset}`, async ({ page }) => {
    const table = await openWithDeposits(page);
    const popover = await openNextCards(page);

    await popover.getByRole('button', { name: preset, exact: true }).click();

    await expect(popover.getByTestId('next-cards-result')).toContainText(result);
    await sendFromPopover(page, 'Send');
    await expect(popover.getByTestId('next-cards-message')).toHaveText('accepted');
    await closeNextCards(page);
    await joinBobThenAlice(page);

    if (hitValue === null) {
      // The round ends at the Join. The next gates come from random(), so only round 1 is read.
      expect((await lastSetNextCards(page)).cards).toHaveLength(2);
      await expect(firstRound(page)).toHaveAttribute('data-outcome', 'adjacent');
      expect([await rankOfCard(page, 'notice-gate-1'), await rankOfCard(page, 'notice-gate-2')]).toEqual(gates);

      return;
    }
    expect([await rankOfCard(page, 'gate-1'), await rankOfCard(page, 'gate-2')]).toEqual(gates);
    expect(await setNextCards(page, table, [hitValue, 1, 9])).toEqual({ ok: true });
    await cardShoot(page);
    await expect(firstRound(page)).toHaveAttribute('data-hit-card', String(hitValue));
  });
});

test('demo#4 Clear empties the queue', async ({ page }) => {
  await openWithDeposits(page);
  const popover = await openNextCards(page);
  await popover.getByRole('button', { name: 'Inside', exact: true }).click();
  await sendFromPopover(page, 'Send');

  const cleared = await sendFromPopover(page, 'Clear');

  expect(cleared.cards).toEqual([]);
  expect(cleared.ok).toBe(true);
  await expect(popover.getByTestId('next-cards-message')).toHaveText('accepted');
  await expect(popover.getByTestId('queue-status')).toHaveText(/^empty/);
  await expect(page.getByTestId('next-cards-mark')).toHaveCount(0);
});

test('demo#4 the queue status shows set and then empty', async ({ page }) => {
  await openWithDeposits(page);
  const popover = await openNextCards(page);
  await expect(page.getByTestId('next-cards-mark')).toHaveCount(0);
  await popover.getByRole('button', { name: 'Inside', exact: true }).click();

  await sendFromPopover(page, 'Send');

  await expect(popover.getByTestId('queue-status')).toHaveText('set · 3 cards');
  await expect(page.getByTestId('next-cards-mark')).toBeVisible();
  await closeNextCards(page);

  await joinBobThenAlice(page);

  await expect(await queueStatus(page)).toHaveText('set · 1 cards');
  await closeNextCards(page);

  // Alice's gates come from random(), so the test reads only the queue status and the mark.
  await cardShoot(page);

  await expect(await queueStatus(page)).toHaveText(/^empty/);
  await expect(page.getByTestId('next-cards-mark')).toHaveCount(0);
});

test('demo#4 suits: the ranks 6, 6, 6 on a 1-deck table get three card values', async ({ page }) => {
  const table = await openWithDeposits(page);
  await openNextCards(page);
  await selectRank(page, 'Gate 1', '6');
  await selectRank(page, 'Gate 2', '6');
  await selectRank(page, 'Hit card', '6');

  const sixes = await sendFromPopover(page, 'Send');

  expect(sixes.cards).toEqual([5, 18, 31]);
  expect(sixes.ok).toBe(true);

  await closeNextCards(page);
  await joinBobThenAlice(page);
  await expect(page.getByTestId('gate-1')).toHaveAttribute('data-value', '5');
  await expect(page.getByTestId('gate-2')).toHaveAttribute('data-value', '18');
  expect(await setNextCards(page, table, [31, 1, 9])).toEqual({ ok: true });
  await onTurnCard(page).getByRole('radio', { name: 'High' }).click();
  await cardShoot(page);
  await expect(firstRound(page)).toHaveAttribute('data-outcome', 'sameRank');
  await openNextCards(page);
  await selectRank(page, 'Gate 1', '6');
  await selectRank(page, 'Gate 2', '2');
  await selectRank(page, 'Hit card', '9');

  const next = await sendFromPopover(page, 'Send');

  const [first] = next.cards ?? [];
  expect(first).toBe(44);
  expect(next.cards).not.toContain(5);
});

test('demo#4 the button "Next cards…" opens the popover below it on the test table', async ({ page }) => {
  await openTestTable(page);

  await nextCardsButton(page).click();

  await expect(page.getByTestId('next-cards-popover')).toBeVisible();
  await expect(page.getByTestId('next-cards-hint')).toHaveCount(0);
});
