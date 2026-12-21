import type { Locator, Page } from '@playwright/test';
import type { ConsoleMessage } from '@stdg/backend-api';
import { TABLE_A, TABLE_B, consoleMessage, stateMessage, tableState } from '../src/chain/testnet/fake-messages';
import { START_TIME, tick } from './support/console';
import { CLIENT_VERSION, installFakeBackend, openTestnetConsole } from './support/fake-backend';
import type { FakeBackendScript } from './support/fake-backend';
import { tableRows } from './support/lobby';
import { clippedItems, expectOneRow } from './support/status-bar';
import { expectReaction } from './support/reaction';
import { playerRow } from './support/table';
import { expect, test } from './support/test';

const PLAYERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;
const START_MS = START_TIME.getTime();

const statusBar = (page: Page): Locator => page.getByTestId('status-bar');

/** One console message with the 2 lobby tables, a low maintainer and a wallet entry for each hello address. */
const consoleWithWallets = (addresses: readonly string[]): ConsoleMessage =>
  consoleMessage({
    tables: [TABLE_A, TABLE_B],
    maintainer: { address: `0:${'c'.repeat(64)}`, ton: '3500000000', timeoutsSent: 4, lastTimeout: null, state: 'low' },
    wallets: addresses.map((address, index) => ({
      address,
      seqno: 0,
      ton: `${index + 1}500000000`,
      dgs: `${(index + 1) * 100}000000000`,
    })),
  });

const READY_TABLES: FakeBackendScript['tables'] = {
  [TABLE_A]: { states: [stateMessage()] },
  [TABLE_B]: { states: [stateMessage()] },
};

/** Opens the table page of `table` through the hash, as a link does. */
const gotoTable = async (page: Page, table: string): Promise<void> => {
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, table);
};

const gotoLobby = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    window.location.hash = '#/';
  });
};

test('demo#3 a console message with 2 lobby tables, a maintainer balance and 5 wallets shows the 2 tables, each wallet balance and the maintainer status, with no network', async ({
  page,
}) => {
  await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });

  await openTestnetConsole(page);

  await expect(tableRows(page)).toHaveCount(2);
  await expect(page.getByTestId(`table-row-${TABLE_A}`)).toBeVisible();
  await expect(page.getByTestId(`table-row-${TABLE_B}`)).toBeVisible();
  await Promise.all(
    PLAYERS.map(async (name, index) => {
      await expect(page.getByTestId(`wallet-ton-${name}`)).toHaveText(`${index + 1}.50`);
      await expect(page.getByTestId(`wallet-dgs-${name}`)).toHaveText(`${(index + 1) * 100}.00`);
    }),
  );
  await expect(statusBar(page).getByTestId('maintainer-ton')).toHaveText('3.500');
  await expect(statusBar(page).getByTestId('maintainer-sent')).toHaveText('4');
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('low');
});

test('demo#6 with the console messages stopped, the status bar keeps the earlier state at 9 s and shows lost contact at 10 s', async ({
  page,
}) => {
  await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('low');

  await tick(page, 9);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('low');

  await tick(page, 1);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('lost contact');
});

test('demo#6 a state message with Timeout failing and exit code 1100 shows Timeout failing and 1100 on the table page, and the lobby page shows the state of the console message', async ({
  page,
}) => {
  await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { ...READY_TABLES, [TABLE_A]: { states: [stateMessage({ maintainer: { lastTimeout: null, timeoutFailing: { exitCode: 1100 } } })] } },
  });
  await openTestnetConsole(page);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('low');

  await gotoTable(page, TABLE_A);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('Timeout failing');
  await expect(statusBar(page).getByTestId('maintainer-exit-code')).toHaveText('1100');
  await expectOneRow(page);
  expect(await clippedItems(page)).toEqual([]);

  await gotoLobby(page);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('low');
  await expect(statusBar(page).getByTestId('maintainer-exit-code')).toHaveCount(0);
});

test('demo#3 the status bar shows the current-turn value from the turn deadline, and the last Timeout as sent from the maintainer field', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: {
      ...READY_TABLES,
      [TABLE_A]: {
        states: [
          stateMessage({
            table: tableState({
              roundId: '12',
              turn: { seatKey: 1, player: TABLE_B, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
            }),
            maintainer: { lastTimeout: { roundId: '11', sentAt: START_MS - 2_000, state: 'sent' }, timeoutFailing: null },
          }),
        ],
      },
    },
  });
  await openTestnetConsole(page);
  await expect(tableRows(page)).toHaveCount(2);
  expect(backend.addresses()).toHaveLength(5);

  await gotoTable(page, TABLE_A);

  await expect(statusBar(page).getByTestId('timeout-state')).toHaveText('Timeout due at 12:00:30');
  await expect(statusBar(page).getByTestId('last-timeout')).toHaveText('sent · round 11');
});

test('demo#4 testnet mode shows no next cards control, no chain time control, no test table and no faucet', async ({ page }) => {
  await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await expect(tableRows(page)).toHaveCount(2);

  await expect(tableRows(page).filter({ hasText: 'Test table' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^\+10 TON$|^\+100 DGS$|Faucet/ })).toHaveCount(0);

  await gotoTable(page, TABLE_A);
  // The config of the state message makes the table page show the ready table.
  await expect(page.getByTestId('next-step')).toBeVisible();
  await expect(page.getByTestId('pot-blind')).toHaveText('1.00');
  await expect(page.getByTestId('table-state')).toHaveCount(0);
  await expect(page.getByTestId('test-controls')).toHaveCount(0);
  await expect(page.getByTestId('next-cards-popover')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Next cards|Chain time|Faucet/ })).toHaveCount(0);
});

test('versioning#3 a backend version with a different MINOR shows the mismatch, and the console sends no message to the table', async ({
  page,
}) => {
  const [major = '', minor = ''] = CLIENT_VERSION.split('.');
  const consoleVersion = `${major}.${minor}`;
  const backendVersion = `${major}.${Number(minor) + 1}`;
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { ...READY_TABLES, [TABLE_A]: { version: `${backendVersion}.0`, states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await expect(tableRows(page)).toHaveCount(2);
  await gotoTable(page, TABLE_A);

  await playerRow(page, 'Alice').getByRole('button', { name: 'Join', exact: true }).click();

  await expectReaction(page, 'row-result-Alice', {
    code: '-1 BackendVersionMismatch',
    why: `The backend has version ${backendVersion}. The console has version ${consoleVersion}. The console sends no action of a player wallet through a backend with a different MAJOR.MINOR.`,
    fix: `Use a backend of version ${consoleVersion}. Or use a console build of version ${backendVersion}.`,
  });
  expect(backend.relayed).toEqual([]);
});

test('versioning#3 an out-of-date table shows the mismatch with the table version of the state message, and the console sends no message to the table', async ({
  page,
}) => {
  const [major = '', minor = ''] = CLIENT_VERSION.split('.');
  const consoleVersion = `${major}.${minor}`;
  const tableVersion = `${major}.${Number(minor) + 1}`;
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: {
      ...READY_TABLES,
      [TABLE_A]: {
        states: [
          stateMessage({ table: null, tableStatus: 'outOfDate', config: null, version: { major: Number(major), minor: Number(minor) + 1, patch: 0 } }),
        ],
      },
    },
  });
  await openTestnetConsole(page);
  await expect(tableRows(page)).toHaveCount(2);
  await gotoTable(page, TABLE_A);

  // The page body shows the mismatch, not the table state "not ready".
  await expect(page.getByTestId('table-mismatch')).toHaveText(
    `⚠ The table has version ${tableVersion}. The console has version ${consoleVersion}. The console sends no action of a player wallet to a table with a different MAJOR.MINOR.`,
  );
  await expect(page.getByTestId('table-state')).toHaveCount(0);

  await playerRow(page, 'Alice').getByRole('button', { name: 'Join', exact: true }).click();

  await expectReaction(page, 'row-result-Alice', {
    code: '-1 VersionMismatch',
    why: `The table has version ${tableVersion}. The console has version ${consoleVersion}. The console sends no action of a player wallet to a table with a different MAJOR.MINOR.`,
    fix: `Use a table of version ${consoleVersion}. Or use a console build of version ${tableVersion} for this table.`,
  });
  expect(backend.relayed).toEqual([]);
});

test('demo#6 before the first console message the status bar shows connecting, and lost contact 10 s after the channel opened', async ({ page }) => {
  await installFakeBackend(page, { console: () => [] });
  await openTestnetConsole(page);

  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('connecting');
  await tick(page, 9);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('connecting');

  await tick(page, 1);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('lost contact');
});

test('versioning#3 a table WebSocket that sends a notReady state and closes with code 4000 shows the table as not ready, and the console opens that WebSocket again 10 s later', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: {
      ...READY_TABLES,
      [TABLE_A]: { states: [stateMessage({ table: null, tableStatus: 'notReady' })], close: { code: 4000, reason: 'notReady' } },
    },
  });
  await openTestnetConsole(page);

  await expect(page.getByTestId(`table-state-${TABLE_A}`)).toHaveText('not ready');
  await expect(page.getByTestId(`table-state-${TABLE_B}`)).toHaveText('no turn');
  expect(backend.tableOpens(TABLE_A)).toBe(1);

  await tick(page, 9);
  expect(backend.tableOpens(TABLE_A)).toBe(1);

  await tick(page, 1);
  await expect.poll(() => backend.tableOpens(TABLE_A)).toBe(2);
  expect(backend.tableOpens(TABLE_B)).toBe(1);
});
