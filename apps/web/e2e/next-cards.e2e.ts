import type { Locator, Page } from '@playwright/test';
import { rankOf } from '../src/game/cards';
import { messageLog, tick } from './support/console';
import { messagesFrom, ranksOf, seatWithInside, sendPreset, tableState, turnRanks } from './support/flow';
import {
  closeNextCards,
  lastSetNextCards,
  nextCardsButton,
  openNextCards,
  selectRank,
  sendFromPopover,
} from './support/next-cards';
import type { Preset } from './support/next-cards';
import { cardButton, cardShoot, onTurnCard } from './support/scenarios';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

// The tests act through the popover of the next cards control. They read the message log and the
// table state through the test handle, and write nothing through it.

interface PresetCase {
  readonly preset: Preset;
  /** The rank index (A = 0) of Gate 1, Gate 2 and the hit card. */
  readonly ranks: readonly [number, number, number];
  readonly result: string;
}

const WAITING_PRESETS: readonly PresetCase[] = [
  { preset: 'Inside', ranks: [2, 8, 4], result: 'win 1×' },
  { preset: 'Post', ranks: [2, 8, 8], result: 'lose 2×' },
  { preset: 'Equal', ranks: [5, 5, 7], result: 'High: win 1× · Low: lose 1×' },
];

const POST_GATES = [2, 8];

/**
 * The history entry of round 1, the round of Bob. The round after it has gates from random(), so
 * it can end at once with adjacent gates and be the newest entry.
 */
const firstRound = (page: Page): Locator => page.locator('[data-testid="history-entry"][data-round-id="1"]');

const rankOfCard = async (page: Page, testId: string): Promise<number> =>
  rankOf(Number(await page.getByTestId(testId).getAttribute('data-value')));

const opsOf = (messages: Awaited<ReturnType<typeof messagesFrom>>): readonly string[] => messages.map(({ op }) => op);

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

const queueStatus = async (page: Page): Promise<Locator> => (await openNextCards(page)).getByTestId('queue-status');

test('demo#4 before the first Join, Send with Inside sends 3 cards, and the Result line has no "this turn" part', async ({
  page,
}) => {
  const table = await openWithDeposits(page);

  const { sent, resultLine } = await sendPreset(page, 'Inside');

  expect(resultLine).toBe('3♠ 9♠ 5♠ · win 1×');
  expect(sent.cards).toEqual([2, 8, 4]);
  await joinBobThenAlice(page);
  expect(await turnRanks(page, table)).toEqual([2, 8]);
  await cardShoot(page);
  await expect(firstRound(page)).toHaveAttribute('data-hit-card', '4');
  await expect(firstRound(page)).toHaveAttribute('data-outcome', 'win');
});

test('demo#4 before the first Join, Adjacent sends the 2 gate cards and round 1 ends with no move', async ({ page }) => {
  await openWithDeposits(page);

  const { sent, resultLine } = await sendPreset(page, 'Adjacent');

  expect(resultLine).toContain('no move');
  expect(sent.cards).toHaveLength(2);
  await joinBobThenAlice(page);
  await expect(firstRound(page)).toHaveAttribute('data-outcome', 'adjacent');
  expect([await rankOfCard(page, 'notice-gate-1'), await rankOfCard(page, 'notice-gate-2')]).toEqual([4, 5]);
});

WAITING_PRESETS.forEach(({ preset, ranks, result }) => {
  test(`demo#4 during a waiting turn, ${preset} puts a filler first, and the next round deals the ranks`, async ({ page }) => {
    const table = await openTestTable(page);
    await seatWithInside(page, ['Bob', 'Alice']);

    const { sent, resultLine } = await sendPreset(page, preset);

    expect(resultLine).toMatch(new RegExp(`^this turn: random; next round: .+ · ${result.replace(/[·×]/g, '.')}$`));
    expect(sent.cards).toHaveLength(4);
    expect(ranksOf(sent).slice(1)).toEqual(ranks);
    const [filler] = sent.cards ?? [];
    await cardShoot(page);
    await expect(firstRound(page)).toHaveAttribute('data-player', 'Bob');
    await expect(firstRound(page)).toHaveAttribute('data-hit-card', String(filler));
    expect(await turnRanks(page, table)).toEqual(ranks.slice(0, 2));
  });
});

test('demo#4 a Pass of the player on turn drops the filler first, and the next round deals the Post ranks', async ({ page }) => {
  const table = await openTestTable(page);
  await seatWithInside(page, ['Bob', 'Alice']);
  await sendPreset(page, 'Post');
  const start = (await messageLog(page)).length;

  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  const messages = await messagesFrom(page, start);
  expect(opsOf(messages)).toEqual(['SetNextCards', 'Pass']);
  const [drop] = messages;
  expect(drop === undefined ? [] : ranksOf(drop)).toEqual([2, 8, 8]);
  expect(await turnRanks(page, table)).toEqual(POST_GATES);
});

test('demo#4 a Timeout of the player on turn drops the filler first, and the next round deals the Post ranks', async ({ page }) => {
  const table = await openTestTable(page);
  await seatWithInside(page, ['Bob', 'Alice']);
  await sendPreset(page, 'Post');
  const start = (await messageLog(page)).length;

  await tick(page, 31);
  await expect.poll(async () => opsOf(await messagesFrom(page, start))).toEqual(['SetNextCards', 'Timeout']);

  const [drop, timeout] = await messagesFrom(page, start);
  expect(drop === undefined ? [] : ranksOf(drop)).toEqual([2, 8, 8]);
  expect(timeout?.ok).toBe(true);
  expect(await turnRanks(page, table)).toEqual(POST_GATES);
});

test('demo#4 a Leave of the player on turn drops the filler first, and the next round deals the Post ranks', async ({ page }) => {
  const table = await openTestTable(page);
  await seatWithInside(page, ['Bob', 'Alice', 'Carol']);
  await sendPreset(page, 'Post');
  const start = (await messageLog(page)).length;

  await rowAction(page, 'Bob', 'Leave');

  const messages = await messagesFrom(page, start);
  expect(opsOf(messages)).toEqual(['SetNextCards', 'Leave']);
  const [drop] = messages;
  expect(drop === undefined ? [] : ranksOf(drop)).toEqual([2, 8, 8]);
  expect(await turnRanks(page, table)).toEqual(POST_GATES);
  expect((await tableState(page, table)).turn?.player).toBe('Alice');
});

test('demo#4 the queue status shows the filler apart, and the popover shows the result of the automatic SetNextCards', async ({
  page,
}) => {
  await openTestTable(page);
  await seatWithInside(page, ['Bob', 'Alice']);
  const { sent } = await sendPreset(page, 'Post');

  await expect(await queueStatus(page)).toHaveText(/^set · 4 cards · filler \S+ for this turn, then 3\S 9\S 9\S$/);
  await closeNextCards(page);
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  await expect(await queueStatus(page)).toHaveText('set · 1 card');
  await expect(page.getByTestId('next-cards-message')).toHaveText('accepted');
  expect((await lastSetNextCards(page)).cards).toEqual(sent.cards?.slice(1));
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

  await expect(await queueStatus(page)).toHaveText('set · 1 card');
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
  await onTurnCard(page).getByRole('radio', { name: 'High' }).click();
  await cardShoot(page);
  await expect(firstRound(page)).toHaveAttribute('data-outcome', 'sameRank');
  await expect(firstRound(page)).toHaveAttribute('data-hit-card', '31');
  await openNextCards(page);
  await selectRank(page, 'Gate 1', '6');
  await selectRank(page, 'Gate 2', '2');
  await selectRank(page, 'Hit card', '9');

  const next = await sendFromPopover(page, 'Send');

  // The shoe holds only 6♣ (44) of the rank 6, unless the random gates of Alice drew it. Then the
  // shoe holds no 6, and the console sends 6♠ (5).
  const { turn } = await tableState(page, table);
  const expected = turn?.gate1 === 44 || turn?.gate2 === 44 ? 5 : 44;
  // A turn waits, so the first card is the filler.
  expect(next.cards?.[1]).toBe(expected);
  expect(next.cards?.slice(1)).not.toContain(18);
});

test('demo#4 the button "Next cards…" opens the popover below it on the test table', async ({ page }) => {
  await openTestTable(page);

  await nextCardsButton(page).click();

  await expect(page.getByTestId('next-cards-popover')).toBeVisible();
  await expect(page.getByTestId('next-cards-hint')).toHaveCount(0);
});
