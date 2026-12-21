import { messageLog } from './support/console';
import { openTestTable, seatTwo } from './support/table';
import { expect, test } from './support/test';

const ROUND_HEADING = /^Round #(\d+)$/;

test('demo#4 the chain time control moves past the deadline, and the maintainer sends the Timeout', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8, 1, 9] });
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  const heading = await page.getByRole('heading', { name: ROUND_HEADING }).textContent();
  const round = ROUND_HEADING.exec(heading ?? '');
  if (round === null || round[1] === undefined) {
    throw new Error(`The round heading ${heading} holds no round id`);
  }
  const [, roundId] = round;
  const before = (await messageLog(page)).length;

  await page.getByTestId('test-controls').getByRole('button', { name: '+60 s', exact: true }).click();

  await expect.poll(async () => (await messageLog(page)).length).toBe(before + 1);
  const added = (await messageLog(page)).slice(before);
  expect(added.filter(({ from }) => from !== 'maintainer')).toEqual([]);
  expect(added.map(({ op, roundId: id }) => ({ op, roundId: id }))).toEqual([{ op: 'Timeout', roundId: BigInt(roundId) }]);
  await expect(page.getByTestId('last-timeout')).toHaveText(`confirmed · round ${roundId}`);
  await expect(page.locator('[data-testid="history-entry"][data-outcome="timeout"]')).toHaveAttribute(
    'data-player',
    'Bob',
  );
  await page.getByTestId('timeout-overlay').getByRole('button', { name: 'Timed out, next round' }).click();
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(page.getByTestId('time-offset')).toHaveText('60');
});

test('demo#4 the chain time control "+10 s" adds 10 s to the time offset', async ({ page }) => {
  await openTestTable(page);
  await expect(page.getByTestId('time-offset')).toHaveText('0');

  await page.getByTestId('test-controls').getByRole('button', { name: '+10 s', exact: true }).click();

  await expect(page.getByTestId('time-offset')).toHaveText('10');
});

test('demo#4 the chain time control "+1 d" adds 86400 s to the time offset', async ({ page }) => {
  await openTestTable(page);
  await expect(page.getByTestId('time-offset')).toHaveText('0');

  await page.getByTestId('test-controls').getByRole('button', { name: '+1 d', exact: true }).click();

  await expect(page.getByTestId('time-offset')).toHaveText('86400');
});
