import type { Locator, Page } from '@playwright/test';
import type { HandleTable } from '../src/chain/simulated/test-handle';
import { RANK_NAMES } from '../src/game/cards';
import { parseDgs } from '../src/game/format';
import { messageLog, tick } from './support/console';
import {
  cardMessage,
  hasEntry,
  playerOnTurn,
  rowMessage,
  SCREEN_BUTTONS,
  sendPreset,
  sendWinningRanks,
  tableState,
  turnRanks,
} from './support/flow';
import type { RankNames } from './support/flow';
import { cardShoot } from './support/scenarios';
import { expectOneRow } from './support/status-bar';
import { deposit, openTestTable, withdraw } from './support/table';
import { expect, test } from './support/test';

// demo.md, the session test: the console played as a person plays it. The test acts only through
// the controls of the page. It reads the state through the test handle and writes nothing through
// it. After each action, it moves the fake clock forward 3 s.

const ACTION_SECONDS = 3;
const MIN_ROUNDS = 10;
// Gate ranks 3 and 9 with the hit card on the post: the Shoot loses 2× the bet.
const POST_RANKS: readonly RankNames[] = [
  ['3', '9', '9'],
  ['2', 'K', 'K'],
  ['4', 'Q', 'Q'],
  ['A', 'J', 'J'],
];

interface Session {
  readonly page: Page;
  readonly table: string;
  /** The deposits less the withdrawals, in units. */
  money: bigint;
  /** The page errors and the console errors. */
  readonly errors: string[];
}

const units = (amount: string): bigint => {
  const value = parseDgs(amount);
  if (value === null) {
    throw new Error(`${amount} is not a DGS amount`);
  }

  return value;
};

/** Runs one action of the tester, then moves the fake clock forward 3 s. */
const act = async <T>(session: Session, action: () => Promise<T>): Promise<T> => {
  const result = await action();
  await tick(session.page, ACTION_SECONDS);

  return result;
};

const roundCount = ({ history }: HandleTable): number => history.filter(({ kind }) => kind === 'round').length;

/** The checks after each round: the money equation, the status bar in one row, and no error. */
const checkRound = async (session: Session): Promise<void> => {
  const { page, table, money, errors } = session;
  const state = await tableState(page, table);
  const balances = Object.values(state.balances).reduce((sum, amount) => sum + BigInt(amount), 0n);

  expect(balances + BigInt(state.pot)).toBe(money);
  await expectOneRow(page);
  expect(errors).toEqual([]);
};

const sessionDeposit = async (session: Session, name: string, amount: string): Promise<void> => {
  await act(session, () => deposit(session.page, name, amount));
  session.money += units(amount);
  await checkRound(session);
};

const screenButton = (page: Page): Locator =>
  page.getByTestId('on-turn-card').getByRole('button', { name: new RegExp(`^(${SCREEN_BUTTONS.join('|')})$`) });

/** Clicks the button of each waiting screen until `target` shows or no screen waits. Gives the buttons that it clicked. */
const clickScreens = async (session: Session, target: Locator | null = null): Promise<readonly string[]> => {
  const { page } = session;
  const button = screenButton(page).first();
  if ((target !== null && (await target.count()) > 0) || (await button.count()) === 0) {
    return [];
  }
  const card = page.getByTestId('on-turn-card');
  const seq = (await card.getAttribute('data-screen-seq')) ?? '';
  const name = (await button.textContent()) ?? '';
  await act(session, () => button.click());
  await expect(card).not.toHaveAttribute('data-screen-seq', seq);

  return [name, ...(await clickScreens(session, target))];
};

/** The player on turn sends `ranks` with the next cards control (the first ranks that the table accepts), then passes. */
const passWith = async (session: Session, candidates?: readonly RankNames[]): Promise<RankNames> => {
  const { page, table } = session;
  const player = await playerOnTurn(page, table);
  const ranks = await act(session, () => sendWinningRanks(page, candidates));
  const pass = await act(session, () => cardMessage(page, player, 'Pass'));
  expect(pass.ok).toBe(true);
  await expect.poll(async () => (await tableState(page, table)).turn?.player).not.toBe(player);
  await checkRound(session);

  return ranks;
};

/** Runs `passWith` until `done` gives true, at most `limit` times. */
const passUntil = async (session: Session, done: (state: HandleTable) => boolean, candidates?: readonly RankNames[], limit = 6): Promise<void> => {
  if (done(await tableState(session.page, session.table))) {
    return;
  }
  if (limit === 0) {
    throw new Error('The table did not reach the state after the Passes');
  }
  await passWith(session, candidates);
  await passUntil(session, done, candidates, limit - 1);
};

/** The player on turn shoots the bet that the card shows. */
const shoot = async (session: Session): Promise<void> => {
  await clickScreens(session);
  await act(session, () => cardShoot(session.page));
  await checkRound(session);
};

/** Checks the traces of a skip of `name`: the history entry and the skip mark. */
const expectSkipTrace = async (page: Page, name: string, count: number): Promise<void> => {
  await expect(page.locator(`[data-testid="history-entry"][data-kind="skip"][data-player="${name}"]`)).toHaveCount(count);
  await expect(page.getByTestId(`seated-row-${name}`).getByTestId('skip-mark')).toBeVisible();
};

const carolOnTurnOrRound = (rounds: number) => (state: HandleTable): boolean =>
  state.turn?.player === 'Carol' || state.history.filter(({ kind, player }) => kind === 'round' && player === 'Carol').length > rounds;

test('demo#1 demo#7 a session of 3 players through the controls of the page', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console error: ${message.text()}`);
    }
  });
  const table = await openTestTable(page);
  const session: Session = { page, table, money: 0n, errors };

  // A Join before the first deposit.
  const early = await act(session, () => rowMessage(page, 'Carol', 'Join'));
  expect(early.ok).toBe(false);
  await expect(page.getByTestId('row-result-Carol')).toHaveText('1203 JoinBelowBlind');
  await expect(page.locator('[data-testid^="seated-row-"]')).toHaveCount(0);
  await checkRound(session);

  await sessionDeposit(session, 'Carol', '3');
  await sessionDeposit(session, 'Bob', '50');
  await sessionDeposit(session, 'Alice', '50');
  // Before the first Join no turn waits, so the Post preset has no filler.
  const post = await act(session, () => sendPreset(page, 'Post'));
  expect(post.sent.cards).toHaveLength(3);
  await act(session, () => rowMessage(page, 'Carol', 'Join'));
  await act(session, () => rowMessage(page, 'Bob', 'Join'));
  await act(session, () => rowMessage(page, 'Alice', 'Join'));
  await expect(page.locator('[data-testid^="seated-row-"]')).toHaveCount(3);
  await checkRound(session);

  // Round 1: Carol pays the blind (balance 2), shoots one blind and hits the post: balance 0.
  expect(await playerOnTurn(page, table)).toBe('Carol');
  await shoot(session);
  expect((await tableState(page, table)).balances.Carol ?? '0').toBe('0');

  // The next turn of Carol is a skip.
  await clickScreens(session);
  await passUntil(session, hasEntry('skip', 'Carol'));
  await expectSkipTrace(page, 'Carol', 1);

  // Carol deposits 2 blinds. Her next turn starts a round.
  await sessionDeposit(session, 'Carol', '2');
  const carolRounds = 1;
  // The turn before the turn of Carol sends the post ranks, so that Carol loses again.
  await passUntil(session, carolOnTurnOrRound(carolRounds), POST_RANKS);
  expect(await playerOnTurn(page, table)).toBe('Carol');
  await expect(page.getByTestId('seated-row-Carol').getByTestId('skip-mark')).toHaveCount(0);
  await shoot(session);
  expect((await tableState(page, table)).balances.Carol ?? '0').toBe('0');

  // Carol makes no deposit: a skip, then the seat removal at her next turn.
  await clickScreens(session);
  await passUntil(session, (state) => state.history.filter(({ kind, player }) => kind === 'skip' && player === 'Carol').length === 2);
  await expectSkipTrace(page, 'Carol', 2);
  await passUntil(session, hasEntry('removal', 'Carol'));
  const removalScreen = page.getByTestId('removal-screen');
  await clickScreens(session, removalScreen);
  await expect(removalScreen).toContainText('Carol lost the seat');
  await expect(page.locator('[data-testid="history-entry"][data-kind="removal"][data-player="Carol"]')).toHaveCount(1);
  await act(session, () => removalScreen.getByRole('button', { name: 'Seat removed, next round' }).click());
  await expect(removalScreen).toHaveCount(0);
  await checkRound(session);

  // A seated player cannot withdraw (1500 SeatedWithdraw). So the player that is not on turn leaves
  // the seat, withdraws and joins again.
  const resting = (await playerOnTurn(page, table)) === 'Bob' ? 'Alice' : 'Bob';
  expect((await act(session, () => rowMessage(page, resting, 'Leave'))).ok).toBe(true);
  await act(session, () => withdraw(page, resting, '5'));
  session.money -= units('5');
  await checkRound(session);
  expect((await act(session, () => rowMessage(page, resting, 'Join'))).ok).toBe(true);
  await checkRound(session);

  // During a waiting turn, a preset of the popover deals the next round.
  await clickScreens(session);
  const ranks = await passWith(session);
  expect(await turnRanks(page, table)).toEqual(ranks.slice(0, 2).map((rank) => RANK_NAMES.findIndex((name) => name === rank)));
  await shoot(session);

  // The Adjacent preset: the next round ends with no move, and the card waits.
  await clickScreens(session);
  const adjacentPlayer = await playerOnTurn(page, table);
  const adjacent = await act(session, () => sendPreset(page, 'Adjacent'));
  expect(adjacent.resultLine).toContain('no move');
  await act(session, () => cardMessage(page, adjacentPlayer, 'Pass'));
  await expect.poll(async () => (await tableState(page, table)).history.some(({ kind, outcome }) => kind === 'round' && outcome === 'adjacent')).toBe(true);
  await checkRound(session);
  const noMove = page.getByTestId('on-turn-card').getByRole('button', { name: 'No move, next round' });
  await expect(noMove).toBeVisible();
  // The gates after the adjacent round come from random(), so more adjacent rounds can follow.
  await expect(page.locator('[data-testid="history-entry"][data-outcome="adjacent"]').first()).toBeVisible();
  await act(session, () => noMove.click());

  // One turn expires with no action, and the simulated maintainer sends the Timeout.
  await clickScreens(session);
  const start = (await messageLog(page)).length;
  const expired = await playerOnTurn(page, table);
  await tick(page, 31);
  await expect.poll(async () => (await messageLog(page)).slice(start).some(({ op, ok }) => op === 'Timeout' && ok)).toBe(true);
  const overlay = page.getByTestId('timeout-overlay');
  await expect(overlay).toContainText(`${expired} has timed out`);
  await expect(page.locator('[data-testid="history-entry"][data-outcome="timeout"]')).toHaveCount(1);
  await checkRound(session);
  await act(session, () => overlay.getByRole('button', { name: 'Timed out, next round' }).click());

  // More rounds, until the history holds at least 10 rounds.
  const playOn = async (): Promise<void> => {
    if (roundCount(await tableState(page, table)) >= MIN_ROUNDS) {
      return;
    }
    await clickScreens(session);
    await passWith(session);
    await shoot(session);
    await playOn();
  };
  await playOn();

  await clickScreens(session);
  expect(roundCount(await tableState(page, table))).toBeGreaterThanOrEqual(MIN_ROUNDS);
  await checkRound(session);
});
