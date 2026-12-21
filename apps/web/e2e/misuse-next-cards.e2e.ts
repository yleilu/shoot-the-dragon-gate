import type { Locator, Page } from '@playwright/test';
import type { LoggedMessage } from '../src/chain/simulated/chain';
import { openConsole } from './support/console';
import { ranksOf, sendRanks, tableState } from './support/flow';
import { openTablePage, openTable } from './support/lobby';
import { nextCardsButton, nextCardsPopover, openNextCards, selectRank, sendFromPopover } from './support/next-cards';
import { expectHint, expectReaction } from './support/reaction';
import { cardButton } from './support/scenarios';
import { deposit, openTestTable, rowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Misuse cases* 38 to 40: the next cards control.

const SIX = 5;

test('demo#8 case 38: on the page of a lobby table, "Next cards…" is disabled, and its hint tells why', async ({ page }) => {
  await openConsole(page);
  await openTable(page);
  await expect(page.getByTestId('open-result')).toHaveText('Table #0 is open');
  await openTablePage(page, 'Table #0');

  await expectHint(
    page,
    nextCardsButton(page),
    'This table runs the production build, which has no next-card queue. Open the page of the test table to set the next cards.',
  );
  await expect(nextCardsPopover(page)).toHaveCount(0);
});

/**
 * Seats Bob and Alice on a 1-deck test table. The gates of the rounds of Bob and Alice draw the 4
 * cards of rank 6, so the shoe holds no 6 at the turn of Alice. Gives the table address.
 */
const drawEachSix = async (page: Page): Promise<string> => {
  const table = await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  // A Pass draws no hit card.
  const first = await sendRanks(page, ['6', '6', '2']);
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  const second = await sendRanks(page, ['6', '6', '2']);
  await cardButton(page, 'Pass').click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  const gates = [first, second].map(ranksOf).flatMap((ranks) => ranks.slice(-3, -1));
  expect(gates).toEqual([SIX, SIX, SIX, SIX]);
  const { turn } = await tableState(page, table);
  expect(turn === null ? null : [turn.gate1, turn.gate2].map((card) => card % 13)).toEqual([SIX, SIX]);

  return table;
};

/** Selects Gate 1 6, Gate 2 2 and Hit card 9 in the open popover, and presses Send. Gives the logged `SetNextCards`. */
const sendWithSix = async (page: Page): Promise<LoggedMessage> => {
  await selectRank(page, 'Gate 1', '6');
  await selectRank(page, 'Gate 2', '2');
  await selectRank(page, 'Hit card', '9');

  return sendFromPopover(page, 'Send');
};

/** Clicks a button of the popover and reads the message result in the same task, before the result of the send comes. */
const clickAndReadMessage = (popover: Locator, button: 'Send' | 'Clear'): Promise<{ readonly text: string; readonly lines: number }> =>
  popover.getByRole('button', { name: button, exact: true }).evaluate(async (element: HTMLElement) => {
    element.click();
    await Promise.resolve();
    const message = document.querySelector('[data-testid="next-cards-message"]');

    return {
      text: message?.textContent ?? '',
      lines: document.querySelectorAll('[data-testid^="next-cards-message-"]').length,
    };
  });

test('demo#8 case 39: Send with a rank that the 1-deck shoe no longer holds is refused with 1702 and the rank', async ({ page }) => {
  const table = await drawEachSix(page);
  const before = await tableState(page, table);
  const popover = await openNextCards(page);

  const sent = await sendWithSix(page);

  expect(sent.ok).toBe(false);
  await expectReaction(popover, 'next-cards-message', {
    code: '1702 NotInShoe',
    why: 'The shoe holds no card of rank 6.',
    fix: 'Pick a rank that the shoe holds.',
  });
  // The refusal changes nothing: no seat, balance, turn, round, history entry or queue.
  expect(await tableState(page, table)).toEqual(before);
});

test('demo#8 a Send and a Clear show "sending" in place of the old message result until their result comes', async ({ page }) => {
  await drawEachSix(page);
  const popover = await openNextCards(page);
  await sendWithSix(page);
  await expect(popover.getByTestId('next-cards-message')).toHaveText('1702 NotInShoe');
  await selectRank(page, 'Gate 1', '3');
  await selectRank(page, 'Gate 2', '9');
  await selectRank(page, 'Hit card', '5');

  expect(await clickAndReadMessage(popover, 'Send')).toEqual({ text: 'sending', lines: 0 });
  await expect(popover.getByTestId('next-cards-message')).toHaveText('accepted');

  expect(await clickAndReadMessage(popover, 'Clear')).toEqual({ text: 'sending', lines: 0 });
  await expect(popover.getByTestId('next-cards-message')).toHaveText('accepted');
  await expect(popover.getByTestId('queue-status')).toHaveText('empty · the draws use random()');
});

test('demo#8 case 40: with adjacent gate ranks, the Hit card select is disabled, and its hint tells why', async ({ page }) => {
  await openTestTable(page);
  const popover = await openNextCards(page);
  const hitCard = popover.getByLabel('Hit card', { exact: true });
  await expect(hitCard).toBeEnabled();

  await selectRank(page, 'Gate 1', '5');
  await selectRank(page, 'Gate 2', '6');

  const rank = await hitCard.inputValue();
  await expectHint(page, hitCard, 'Adjacent gates draw no hit card. Pick gate ranks that are not adjacent to enable it.');
  // The keys of the keyboard leave the rank of the disabled select as it is.
  await hitCard.press('ArrowDown');
  expect(await hitCard.inputValue()).toBe(rank);
  await selectRank(page, 'Gate 2', '9');
  await expect(hitCard).toBeEnabled();
});
