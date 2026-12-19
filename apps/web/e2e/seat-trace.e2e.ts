import type { Page } from '@playwright/test';
import { messageLog, tick } from './support/console';
import {
  clickScreensUntil,
  hasEntry,
  passWithPreset,
  passWithPresetUntil,
  playerOnTurn,
  rowMessage,
  sendPreset,
  sendWinningRanks,
  tableState,
} from './support/flow';
import { cardShoot, quickStep } from './support/scenarios';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';
import type { HandleTable } from '../src/chain/simulated/test-handle';

// demo.md intent 7 and table-flow.md intents 6 and 8. The tests act through the controls of the
// page. They read the state through the test handle and write nothing through it.

/** The texts of the seated rows, the seat ring and the bench rows. */
const seatLayout = async (page: Page): Promise<readonly (readonly string[])[]> => [
  await page.locator('[data-testid^="seated-row-"]').evaluateAll((rows) => rows.map((row) => row.dataset.testid ?? '')),
  await page.locator('[data-testid^="ring-seat-"]').evaluateAll((seats) => seats.map((seat) => seat.dataset.testid ?? '')),
  await page.locator('[data-testid^="bench-row-"]').evaluateAll((rows) => rows.map((row) => row.dataset.testid ?? '')),
];

// A balance of 0 can have no ledger entry.
const balanceOf = async (page: Page, table: string, name: string): Promise<string> =>
  (await tableState(page, table)).balances[name] ?? '0';

/**
 * Seats Carol, Bob and Alice in this order, with the Post preset before the first Join. Carol
 * deposits 3 blinds and pays the blind at her first turn. Her Shoot of one blind hits a post and
 * loses 2 blinds, so her balance is 0. Gives the table address.
 */
const carolLosesHerBalance = async (page: Page): Promise<string> => {
  const table = await openTestTable(page);
  await deposit(page, 'Carol', '3');
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  await sendPreset(page, 'Post');
  await rowAction(page, 'Carol', 'Join');
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await expect(page.getByTestId('turn-player')).toHaveText('Carol');
  await expect(page.getByTestId('bet-amount')).toHaveText('1.00');

  await cardShoot(page);

  await expect.poll(() => balanceOf(page, table, 'Carol')).toBe('0');
  // The gates of the next round come from random(). They can be adjacent, so the card can wait.
  await clickScreensUntil(page);

  return table;
};

/** Passes with a preset until the table skips the turn of Carol, and checks the traces of the skip. */
const skipCarol = async (page: Page, table: string): Promise<void> => {
  await passWithPresetUntil(page, table, hasEntry('skip', 'Carol'));

  const skip = page.locator('[data-testid="history-entry"][data-kind="skip"][data-player="Carol"]');
  await expect(skip).toHaveCount(1);
  await expect(skip).toContainText('turn skipped');
  const mark = page.getByTestId('seated-row-Carol').getByTestId('skip-mark');
  await expect(mark).toBeVisible();
  await expect(mark).toContainText('Deposit to one blind or more before the next turn');
  await expect(mark).toHaveAttribute('title', 'Deposit 1.00 DGS or more');
};

test('table-flow#8 demo#1 a Join below one blind shows 1203 JoinBelowBlind and changes no seat, and a deposit lets it seat', async ({
  page,
}) => {
  await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await deposit(page, 'Dave', '0.5');
  const before = await seatLayout(page);

  const refused = await rowMessage(page, 'Dave', 'Join');

  expect(refused.ok).toBe(false);
  await expect(page.getByTestId('row-result-Dave')).toHaveText('1203 JoinBelowBlind');
  expect(await seatLayout(page)).toEqual(before);

  await deposit(page, 'Dave', '0.5');
  const accepted = await rowMessage(page, 'Dave', 'Join');

  expect(accepted.ok).toBe(true);
  await expect(page.getByTestId('seated-row-Dave')).toBeVisible();
  await expect(page.getByTestId('ring-seat-Dave')).toBeVisible();
});

test('demo#7 table-flow#6 a skip shows a history entry and the skip mark, and a second short turn shows the removal screen', async ({
  page,
}) => {
  const table = await carolLosesHerBalance(page);
  await skipCarol(page, table);

  await passWithPresetUntil(page, table, hasEntry('removal', 'Carol'));
  await clickScreensUntil(page, page.getByTestId('removal-screen'));

  const screen = page.getByTestId('removal-screen');
  await expect(screen).toContainText('Carol lost the seat');
  await expect(screen).toContainText('The player balance was less than one blind at two turns in a row of Carol.');
  const next = await playerOnTurn(page, table);
  await expect(screen).toContainText(`Next on turn: ${next}`);
  const removal = page.locator('[data-testid="history-entry"][data-kind="removal"][data-player="Carol"]');
  await expect(removal).toContainText('seat removed');
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
  await expect(page.getByTestId('skip-mark')).toHaveCount(0);

  // The screen stays while the time runs.
  await tick(page, 3);
  await expect(screen).toBeVisible();
  const sent = (await messageLog(page)).length;

  await screen.getByRole('button', { name: 'Seat removed, next round' }).click();

  await expect(screen).toHaveCount(0);
  await expect(page.getByTestId('turn-player')).toHaveText(next);
  expect(await messageLog(page)).toHaveLength(sent);
});

test('demo#7 table-flow#6 a deposit of one blind after the skip pays the pot blind at the next turn, and no removal screen shows', async ({
  page,
}) => {
  const table = await carolLosesHerBalance(page);
  // The skip of Carol comes at the end of the turn of Alice, so Bob is then on turn with the Inside ranks.
  await skipCarol(page, table);
  expect(await playerOnTurn(page, table)).toBe('Bob');
  await deposit(page, 'Carol', '1');
  await clickScreensUntil(page);

  // Bob bets the whole pot and wins it, so a new pot starts, and Carol owes its blind.
  const { potNumber } = await tableState(page, table);
  await quickStep(page, 'Max').click();
  await cardShoot(page);
  await expect.poll(async () => (await tableState(page, table)).potNumber).toBe(potNumber + 1);
  await clickScreensUntil(page);

  // Carol's next turn starts a round: her second round entry, or her waiting turn.
  const carolRounds = ({ history }: HandleTable): number =>
    history.filter(({ kind, player }) => kind === 'round' && player === 'Carol').length;
  await passWithPresetUntil(page, table, (state) => state.turn?.player === 'Carol' || carolRounds(state) === 2);

  const state = await tableState(page, table);
  expect(state.skipMarks).toEqual([]);
  // Carol had one blind after the deposit, and the new pot charged it.
  expect(state.balances.Carol ?? '0').toBe('0');

  await expect(page.getByTestId('seated-row-Carol').getByTestId('skip-mark')).toHaveCount(0);
  await expect(page.getByTestId('removal-screen')).toHaveCount(0);
  expect(state.history.some(({ kind }) => kind === 'removal')).toBe(false);
});

test('demo#7 the removal screen waits through a Timeout with the lag line, and "Skip to now" drops both screens', async ({ page }) => {
  const table = await carolLosesHerBalance(page);
  await skipCarol(page, table);
  await passWithPresetUntil(page, table, hasEntry('removal', 'Carol'));
  await clickScreensUntil(page, page.getByTestId('removal-screen'));
  const screen = page.getByTestId('removal-screen');
  await expect(screen).toBeVisible();
  // A preset with a filler during the waiting turn: the Timeout drops the filler, so the next gates are not adjacent.
  await sendWinningRanks(page);
  const start = (await messageLog(page)).length;

  await tick(page, 31);
  await expect.poll(async () => (await messageLog(page)).slice(start).some(({ op, ok }) => op === 'Timeout' && ok)).toBe(true);

  const { roundId } = await tableState(page, table);
  await expect(screen).toBeVisible();
  await expect(page.getByTestId('lag-line')).toHaveText(`Chain is at round ${roundId}, 1 screen left`);
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  const sent = (await messageLog(page)).length;

  await page.getByRole('button', { name: 'Skip to now' }).click();

  await expect(screen).toHaveCount(0);
  await expect(page.getByTestId('timeout-overlay')).toHaveCount(0);
  await expect(page.getByTestId('lag-line')).toHaveCount(0);
  await expect(page.getByTestId('turn-player')).toHaveText(await playerOnTurn(page, table));
  expect(await messageLog(page)).toHaveLength(sent);
});

test('demo#1 demo#4 the adjacent-gates card waits through a Timeout with the lag line, and "Skip to now" drops both screens', async ({
  page,
}) => {
  const table = await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  await deposit(page, 'Carol', '50');
  await sendPreset(page, 'Inside');
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  await rowAction(page, 'Carol', 'Join');
  // Bob waits with 3 and 9. Alice then gets the adjacent ranks 5 and 6.
  await sendPreset(page, 'Adjacent');
  await rowMessage(page, 'Bob', 'Pass');
  const notice = page.getByRole('button', { name: 'No move, next round' });
  await expect(notice).toBeVisible();
  await expect.poll(async () => hasEntry('round', 'Alice')(await tableState(page, table))).toBe(true);
  // The round after the adjacent round has gates from random(). A preset with a filler during the
  // waiting turn makes the gates after the Timeout not adjacent.
  const waiting = await playerOnTurn(page, table);
  await sendWinningRanks(page);
  const start = (await messageLog(page)).length;

  await tick(page, 31);
  await expect.poll(async () => (await messageLog(page)).slice(start).some(({ op, ok }) => op === 'Timeout' && ok)).toBe(true);

  const { roundId, history } = await tableState(page, table);
  // The history is newest first. Random gates can give Alice a second round, so the test takes her oldest round: the adjacent one.
  const aliceRound = history.filter(({ kind, player }) => kind === 'round' && player === 'Alice').at(-1);
  expect(aliceRound?.outcome).toBe('adjacent');
  const aliceSeq = Number(aliceRound?.seq);
  // The screens after the adjacent round of Alice: the Timeout, and each adjacent round of random gates before it.
  const later = history.filter(
    ({ kind, outcome, seq }) => kind === 'round' && Number(seq) > aliceSeq && (outcome === 'timeout' || outcome === 'adjacent'),
  ).length;
  await expect(notice).toBeVisible();
  await expect(page.getByTestId('lag-line')).toHaveText(`Chain is at round ${roundId}, ${later} ${later === 1 ? 'screen' : 'screens'} left`);
  // After the round of Alice, the turn goes to Carol, then Bob, then Alice. Each adjacent round on the way adds one screen.
  expect(later).toBe(['Carol', 'Bob', 'Alice'].indexOf(waiting) + 1);
  const sent = (await messageLog(page)).length;

  await page.getByRole('button', { name: 'Skip to now' }).click();

  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId('lag-line')).toHaveCount(0);
  await expect(page.getByTestId('turn-player')).toHaveText(await playerOnTurn(page, table));
  expect(await messageLog(page)).toHaveLength(sent);
});
