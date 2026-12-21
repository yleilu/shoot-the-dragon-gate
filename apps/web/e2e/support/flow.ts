import { expect, type Locator, type Page } from '@playwright/test';
import type { HandleTable } from '../../src/chain/simulated/test-handle';
import { rankOf } from '../../src/game/cards';
import type { LoggedMessage } from '../../src/chain/simulated/chain';
import { messageLog } from './console';
import { closeNextCards, openNextCards, selectRank, sendFromPopover } from './next-cards';
import type { Preset } from './next-cards';
import { cardButton, cardShoot } from './scenarios';
import { deposit, openTestTable, rowAction } from './table';

/** Reads the state of `table` through `window.__stdgSim`. The read writes nothing. */
export const tableState = async (page: Page, table: string): Promise<HandleTable> => {
  const state = await page.evaluate((address) => window.__stdgSim.table(address), table);
  if (state === null) {
    throw new Error(`The simulated chain has no table ${table}`);
  }

  return state;
};

/** The ranks (A = 0) of the gates of the turn on the chain. */
export const turnRanks = async (page: Page, table: string): Promise<readonly number[]> => {
  const { turn } = await tableState(page, table);
  if (turn === null) {
    throw new Error('No turn waits on the chain');
  }

  return [rankOf(turn.gate1), rankOf(turn.gate2)];
};

/** The ranks of the card values of a `SetNextCards`. */
export const ranksOf = ({ cards }: LoggedMessage): readonly number[] => (cards ?? []).map(rankOf);

/**
 * Clicks a preset in the popover of the next cards control, presses Send, and closes the popover.
 * Gives the logged `SetNextCards` and the text of the Result line before the Send.
 */
export const sendPreset = async (page: Page, preset: Preset): Promise<{ readonly sent: LoggedMessage; readonly resultLine: string }> => {
  const popover = await openNextCards(page);
  await popover.getByRole('button', { name: preset, exact: true }).click();
  const resultLine = (await popover.getByTestId('next-cards-result').textContent()) ?? '';
  const sent = await sendFromPopover(page, 'Send');
  await closeNextCards(page);

  return { sent, resultLine };
};

/** The messages of the log after the first `start` messages. */
export const messagesFrom = async (page: Page, start: number): Promise<readonly LoggedMessage[]> =>
  (await messageLog(page)).slice(start);

/**
 * Deposits `amount` DGS for each player, sends the Inside preset before the first Join, and joins
 * the players in order. The first player is then on turn with 3 and 9, and the queue holds the 5.
 */
export const seatWithInside = async (page: Page, players: readonly string[], amount = '50'): Promise<void> => {
  await players.reduce(async (previous, name) => {
    await previous;
    await deposit(page, name, amount);
  }, Promise.resolve());
  await sendPreset(page, 'Inside');
  await players.reduce(async (previous, name) => {
    await previous;
    await rowAction(page, name, 'Join');
    await expect(page.getByTestId(`seated-row-${name}`)).toBeVisible();
  }, Promise.resolve());
};

/** The buttons of the waiting screens of the on-turn card (demo.md *On-turn card*). */
export const SCREEN_BUTTONS = ['No move, next round', 'Timed out, next round', 'Seat removed, next round'] as const;

const screenButton = (page: Page): Locator =>
  page.getByTestId('on-turn-card').getByRole('button', { name: new RegExp(`^(${SCREEN_BUTTONS.join('|')})$`) });

/**
 * Clicks the button of each waiting screen of the on-turn card, oldest first, until `target` is
 * visible or no screen waits. Gives the names of the buttons that it clicked.
 */
export const clickScreensUntil = async (page: Page, target: Locator | null = null): Promise<readonly string[]> => {
  const clicked: string[] = [];
  const step = async (): Promise<void> => {
    if (target !== null && (await target.count()) > 0) {
      return;
    }
    const button = screenButton(page).first();
    if ((await button.count()) === 0) {
      return;
    }
    const name = (await button.textContent()) ?? '';
    const card = page.getByTestId('on-turn-card');
    const seq = (await card.getAttribute('data-screen-seq')) ?? '';
    clicked.push(name);
    await button.click();
    // The card moves to the next screen or to the turn.
    await expect(card).not.toHaveAttribute('data-screen-seq', seq);
    await step();
  };
  await step();

  return clicked;
};

/** Runs `press` and waits until the message log holds the message `action` from `name`. Gives that message. */
const sentBy = async (page: Page, name: string, action: string, press: () => Promise<void>): Promise<LoggedMessage> => {
  const start = (await messageLog(page)).length;
  await press();
  await expect.poll(async () => (await messagesFrom(page, start)).some(({ op, from }) => op === action && from === name)).toBe(true);
  const sent = (await messagesFrom(page, start)).find(({ op, from }) => op === action && from === name);
  if (sent === undefined) {
    throw new Error(`The message log holds no ${action} of ${name}`);
  }

  return sent;
};

/** Clicks the row action `action` of `name` and waits for its message in the message log. */
export const rowMessage = async (page: Page, name: string, action: 'Join' | 'Leave'): Promise<LoggedMessage> =>
  sentBy(page, name, action, () =>
    page
      .locator(`[data-testid="seated-row-${name}"], [data-testid="bench-row-${name}"]`)
      .getByRole('button', { name: action, exact: true })
      .click(),
  );

/**
 * Checks that the on-turn card shows the turn of `name`, presses its button `action` and waits for
 * the message in the message log.
 */
export const cardMessage = async (page: Page, name: string, action: 'Shoot' | 'Pass'): Promise<LoggedMessage> => {
  await expect(page.getByTestId('turn-player')).toHaveText(name);

  return sentBy(page, name, action, () => cardButton(page, action).click());
};

/** The player on turn on the chain. */
export const playerOnTurn = async (page: Page, table: string): Promise<string> => {
  const { turn } = await tableState(page, table);
  if (turn === null) {
    throw new Error('No turn waits on the chain');
  }

  return turn.player;
};

/** The rank names of Gate 1, Gate 2 and the hit card. */
export type RankNames = readonly [string, string, string];

// Ranks with a hit between gates that are not adjacent: each one wins 1×. In a 1-deck shoe the
// earlier rounds can use up a rank. Then the console sends a card that the shoe does not hold, and
// the table refuses it, so `sendWinningRanks` tries the next ranks.
const WINNING_RANKS: readonly RankNames[] = [
  ['3', '9', '5'],
  ['2', 'K', '7'],
  ['4', 'Q', '8'],
  ['A', 'J', '6'],
  ['5', '10', '7'],
];

/** Selects the ranks in the popover of the next cards control and presses Send. Gives the logged `SetNextCards`. */
export const sendRanks = async (page: Page, [gate1, gate2, hit]: RankNames): Promise<LoggedMessage> => {
  await openNextCards(page);
  await selectRank(page, 'Gate 1', gate1);
  await selectRank(page, 'Gate 2', gate2);
  await selectRank(page, 'Hit card', hit);
  const sent = await sendFromPopover(page, 'Send');
  await closeNextCards(page);

  return sent;
};

/** Sends the first ranks of `WINNING_RANKS` that the table accepts. Gives the ranks. */
export const sendWinningRanks = async (page: Page, candidates: readonly RankNames[] = WINNING_RANKS): Promise<RankNames> => {
  const [first, ...rest] = candidates;
  if (first === undefined) {
    throw new Error('The table refused each of the winning ranks');
  }
  const sent = await sendRanks(page, first);

  return sent.ok ? first : sendWinningRanks(page, rest);
};

/**
 * Sends winning ranks with the next cards control during the waiting turn, then the player on turn
 * passes on the on-turn card. The chain connection drops the filler before the Pass, so the next
 * round deals the ranks. Gives the player that passed.
 */
export const passWithPreset = async (page: Page, table: string): Promise<string> => {
  const player = await playerOnTurn(page, table);
  await sendWinningRanks(page);
  const pass = await cardMessage(page, player, 'Pass');
  expect(pass.ok).toBe(true);
  // The log records the message before the table view folds its events, so wait for the new turn.
  await expect.poll(async () => (await tableState(page, table)).turn?.player).not.toBe(player);

  return player;
};

/** Runs `passWithPreset` until `done` gives true for the table state, at most `limit` times. */
export const passWithPresetUntil = async (
  page: Page,
  table: string,
  done: (state: HandleTable) => boolean,
  limit = 6,
): Promise<void> => {
  if (done(await tableState(page, table))) {
    return;
  }
  if (limit === 0) {
    throw new Error('The table did not reach the state after the Passes');
  }
  await passWithPreset(page, table);
  await passWithPresetUntil(page, table, done, limit - 1);
};

/** True when the history holds an entry of `kind` for `player`. */
export const hasEntry =
  (kind: 'round' | 'skip' | 'removal', player: string) =>
  ({ history }: HandleTable): boolean =>
    history.some((entry) => entry.kind === kind && entry.player === player);

// A balance of 0 can have no ledger entry.
export const balanceOf = async (page: Page, table: string, name: string): Promise<string> =>
  (await tableState(page, table)).balances[name] ?? '0';

/**
 * Seats Carol, Bob and Alice in this order, with the Post preset before the first Join. Carol
 * deposits 3 blinds and pays the blind at her first turn. Her Shoot of one blind hits a post and
 * loses 2 blinds, so her balance is 0. Gives the table address.
 */
export const carolLosesHerBalance = async (page: Page): Promise<string> => {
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
