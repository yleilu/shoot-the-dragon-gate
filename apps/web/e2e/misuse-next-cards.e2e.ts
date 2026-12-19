import { openConsole } from './support/console';
import { ranksOf, sendRanks, tableState } from './support/flow';
import { openTablePage, openTable } from './support/lobby';
import { nextCardsButton, nextCardsPopover, openNextCards, selectRank, sendFromPopover } from './support/next-cards';
import { expectHint, expectReaction } from './support/reaction';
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

test('demo#8 case 39: Send with a rank that the 1-deck shoe no longer holds is refused with 1702 and the rank', async ({ page }) => {
  const table = await openTestTable(page);
  await deposit(page, 'Bob', '50');
  await deposit(page, 'Alice', '50');
  // The gates of the rounds of Bob and Alice draw the 4 cards of rank 6. A Pass draws no hit card.
  const first = await sendRanks(page, ['6', '6', '2']);
  await rowAction(page, 'Bob', 'Join');
  await rowAction(page, 'Alice', 'Join');
  const second = await sendRanks(page, ['6', '6', '2']);
  await rowAction(page, 'Bob', 'Pass');
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  const gates = [first, second].map(ranksOf).flatMap((ranks) => ranks.slice(-3, -1));
  expect(gates).toEqual([SIX, SIX, SIX, SIX]);
  const { turn } = await tableState(page, table);
  expect(turn === null ? null : [turn.gate1, turn.gate2].map((card) => card % 13)).toEqual([SIX, SIX]);

  const before = await tableState(page, table);
  const popover = await openNextCards(page);
  await selectRank(page, 'Gate 1', '6');
  await selectRank(page, 'Gate 2', '2');
  await selectRank(page, 'Hit card', '9');
  const sent = await sendFromPopover(page, 'Send');

  expect(sent.ok).toBe(false);
  await expectReaction(popover, 'next-cards-message', {
    code: '1702 NotInShoe',
    why: 'The shoe holds no card of rank 6.',
    fix: 'Pick a rank that the shoe holds.',
  });
  // The refusal changes nothing: no seat, balance, turn, round, history entry or queue.
  expect(await tableState(page, table)).toEqual(before);
});

test('demo#8 case 40: with adjacent gate ranks, the Hit card select is disabled, and its hint tells why', async ({ page }) => {
  await openTestTable(page);
  const popover = await openNextCards(page);
  const hitCard = popover.getByLabel('Hit card', { exact: true });
  await expect(hitCard).toBeEnabled();

  await selectRank(page, 'Gate 1', '5');
  await selectRank(page, 'Gate 2', '6');

  await expectHint(page, hitCard, 'Adjacent gates draw no hit card. Pick gate ranks that are not adjacent to enable it.');
  await selectRank(page, 'Gate 2', '9');
  await expect(hitCard).toBeEnabled();
});
