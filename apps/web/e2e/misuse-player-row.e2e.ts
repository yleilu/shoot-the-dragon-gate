import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { Cell } from '@ton/core';
import { defaultConfig } from '@ton/sandbox';
// The two fee modules by path: the package index imports the JSON build files, which the test runner cannot load.
import { feePricesOf } from '../../../packages/contracts-ts/src/fee-prices';
import { minTon } from '../../../packages/contracts-ts/src/fees';
import { formatDgs } from '../src/game/format';
import { WALLET_FEE_RESERVE } from '../src/game/wallet-fee';
import { messageLog, openConsole, tick } from './support/console';
import { playerOnTurn, seatWithInside, tableState } from './support/flow';
import { openTable, openTablePage, setStepper } from './support/lobby';
import { expectReaction, stateOf } from './support/reaction';
import { deposit, openTestTable, playerRow, rowAction, tableOfPage } from './support/table';
import type { RowAction } from './support/table';
import { expect, test } from './support/test';

// demo.md *Misuse cases* 1, 2, 3, 5, 29 and 41: the actions of a player row. Cases 4, 6 and 7 are in testnet-sends.e2e.ts.

// The version of the console build, from the root `version.json`, as `src/version.ts` reads it.
const { version: CLIENT_VERSION } = JSON.parse(readFileSync(new URL('../../../version.json', import.meta.url), 'utf8')) as { version: string };

// The minimum TON of a Join at the default fee prices of the simulated chain (demo.md *Chain connection*).
const JOIN_TON = minTon('Join', feePricesOf(Cell.fromBase64(defaultConfig)));

// The turn time of the test table is 30 s. The fake clock moves past it as a person waits.
const PAST_DEADLINE_SECONDS = 31;

/** Clicks a row action and checks the refusal in the result area of the row, with the state unchanged. */
const expectRowRefusal = async (
  page: Page,
  name: string,
  action: RowAction,
  expected: Parameters<typeof expectReaction>[2],
): Promise<void> => {
  const table = await tableOfPage(page);
  const before = await stateOf(page, table);

  await rowAction(page, name, action);

  await expectReaction(page, `row-result-${name}`, expected);
  expect(await stateOf(page, table)).toEqual(before);
};

test('demo#8 case 1: a Join with a player balance of one blind less 1 unit is refused with 1203', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Carol', '0.999999999');

  await expectRowRefusal(page, 'Carol', 'Join', {
    code: '1203 JoinBelowBlind',
    why: 'The table balance of Carol is 0.999999999 DGS. A Join needs one blind: 1.00 DGS.',
    fix: 'Deposit 0.000000001 DGS or more, then press Join.',
  });
  await expect(page.getByTestId('bench-row-Carol')).toBeVisible();
});

test('demo#8 case 1: a Join with no player balance is refused with 1203, and a deposit of one blind seats the player', async ({
  page,
}) => {
  await openTestTable(page);

  await expectRowRefusal(page, 'Dave', 'Join', {
    code: '1203 JoinBelowBlind',
    why: 'The table balance of Dave is 0.00 DGS. A Join needs one blind: 1.00 DGS.',
    fix: 'Deposit 1.00 DGS or more, then press Join.',
  });

  await deposit(page, 'Dave', '1');
  await rowAction(page, 'Dave', 'Join');
  await expect(page.getByTestId('row-result-Dave')).toHaveText('ok');
  await expect(page.getByTestId('seated-row-Dave')).toBeVisible();
});

test('demo#8 case 2: the seat button shows Join on a bench row and Leave after the result of the Join', async ({ page }) => {
  await openTestTable(page);
  await deposit(page, 'Alice', '5');
  const button = page.getByTestId('seat-button-Alice');
  await expect(button).toHaveText('Join');
  await expect(playerRow(page, 'Alice').getByRole('button', { name: 'Leave', exact: true })).toHaveCount(0);
  const before = await button.boundingBox();

  await rowAction(page, 'Alice', 'Join');

  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
  await expect(button).toHaveText('Leave');
  await expect(playerRow(page, 'Alice').getByRole('button', { name: 'Join', exact: true })).toHaveCount(0);
  const after = await button.boundingBox();
  // The seated row can be taller than the bench row, so only the column and the size stay the same.
  expect([after?.x, after?.width, after?.height]).toEqual([before?.x, before?.width, before?.height]);
});

test('demo#8 case 3: a Join at a table with each seat in use is refused with 1202', async ({ page }) => {
  await openConsole(page);
  await setStepper(page, 'Max seats', 2);
  await openTable(page);
  await expect(page.getByTestId('open-result')).toHaveText('Table #0 is open');
  await openTablePage(page, 'Table #0');
  await deposit(page, 'Alice', '5');
  await deposit(page, 'Bob', '5');
  await deposit(page, 'Carol', '5');
  await rowAction(page, 'Alice', 'Join');
  await rowAction(page, 'Bob', 'Join');

  await expectRowRefusal(page, 'Carol', 'Join', {
    code: '1202 TableFull',
    why: 'All 2 seats are in use.',
    fix: 'Wait for a Leave, or open a table with more seats.',
  });
});

test('demo#8 case 5: a Leave of the player on turn before the deadline shows ok and moves the turn', async ({ page }) => {
  const table = await openTestTable(page);
  await seatWithInside(page, ['Bob', 'Alice', 'Carol']);
  expect(await playerOnTurn(page, table)).toBe('Bob');

  await rowAction(page, 'Bob', 'Leave');

  await expect(page.getByTestId('row-result-Bob')).toHaveText('ok');
  await expect(page.getByTestId('bench-row-Bob')).toBeVisible();
  // The next round has random cards. Adjacent gates for Alice move the turn on to Carol at once.
  await expect.poll(async () => ['Alice', 'Carol'].includes(await playerOnTurn(page, table))).toBe(true);
});

test('demo#8 case 5: a Leave of the player on turn after the deadline shows ok, because Leave has no deadline check', async ({
  page,
}) => {
  // The maintainer is below the Timeout reserve, so that no Timeout comes.
  const table = await openTestTable(page, { maintainerTon: '0.05' });
  await seatWithInside(page, ['Bob', 'Alice', 'Carol']);
  await tick(page, PAST_DEADLINE_SECONDS);
  const { turn } = await tableState(page, table);
  expect(turn === null ? 0 : turn.deadline).toBeLessThan(await page.evaluate(() => window.__stdgSim.chainTime()));

  await rowAction(page, 'Bob', 'Leave');

  await expect(page.getByTestId('row-result-Bob')).toHaveText('ok');
  await expect(page.getByTestId('bench-row-Bob')).toBeVisible();
  // The next round has random cards. Adjacent gates for Alice move the turn on to Carol at once.
  await expect.poll(async () => ['Alice', 'Carol'].includes(await playerOnTurn(page, table))).toBe(true);
});

test('demo#8 case 29: a Join from a wallet with too little TON gets C5 and sends nothing, and the TON faucet fixes it', async ({
  page,
}) => {
  const table = await openTestTable(page, { playerTon: { player: 'Carol', ton: '0.05' } });
  const sent = (await messageLog(page)).length;

  await expectRowRefusal(page, 'Carol', 'Join', {
    code: 'C5 WalletTonLow',
    why: `Carol holds 0.05 TON. The Join needs ${formatDgs(JOIN_TON + WALLET_FEE_RESERVE)} TON: ${formatDgs(JOIN_TON)} TON for the message and 0.01 TON for the wallet fee.`,
    fix: 'Press "+10 TON" for Carol on the lobby page.',
  });
  expect((await messageLog(page)).length).toBe(sent);

  await page.getByRole('link', { name: 'Lobby' }).first().click();
  await page.getByTestId('wallet-row-Carol').getByRole('button', { name: '+10 TON' }).click();
  await expect(page.getByTestId('wallet-ton-Carol')).toHaveText(/^10\.0\d$/);
  await openTablePage(page, 'Test table');
  await deposit(page, 'Carol', '1');
  await rowAction(page, 'Carol', 'Join');

  await expect(page.getByTestId('row-result-Carol')).toHaveText('ok');
  expect((await tableState(page, table)).seats).toContain('Carol');
});

test('demo#8 case 41: a Join to a table with another MINOR gets -1, sends nothing and seats nobody', async ({ page }) => {
  const [major = '', minor = ''] = CLIENT_VERSION.split('.');
  const consoleVersion = `${major}.${minor}`;
  const tableVersion = `${major}.${Number(minor) + 1}`;
  const table = await openTestTable(page, { testTableVersion: `${tableVersion}.0` });
  const sent = (await messageLog(page)).length;

  await expectRowRefusal(page, 'Alice', 'Join', {
    code: '-1 VersionMismatch',
    why: `The table has version ${tableVersion}. The console has version ${consoleVersion}. The console sends no action of a player wallet to a table with a different MAJOR.MINOR.`,
    fix: `Use a table of version ${consoleVersion}. Or use a console build of version ${tableVersion} for this table.`,
  });
  expect((await messageLog(page)).length).toBe(sent);
  expect((await tableState(page, table)).seats).toEqual([]);
});
