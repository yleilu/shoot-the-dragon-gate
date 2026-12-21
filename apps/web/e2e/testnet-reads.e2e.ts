import type { Locator, Page } from '@playwright/test';
import type { ConsoleMessage, TableEventMessage } from '@stdg/backend-api';
import { TABLE_A, TABLE_B, consoleMessage, stateMessage, tableState } from '../src/chain/testnet/fake-messages';
import { shortAddress } from '../src/game/format';
import { START_TIME, tick } from './support/console';
import { CLIENT_VERSION, installFakeBackend, openTestnetConsole } from './support/fake-backend';
import type { FakeBackendScript } from './support/fake-backend';
import { playedRound, shortTurnRemoval, skippedTurn, timeoutRemoval } from '../src/chain/testnet/fake-events';
import { openButton, tableRows } from './support/lobby';
import { clippedItems, expectOneRow } from './support/status-bar';
import { expectHint, expectReaction, openMoveDgs } from './support/reaction';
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

test('demo#6 before the first console message the status bar shows connecting with no warning mark, the open button is disabled with the connecting hint, and 10 s after the channel opens the state is lost contact', async ({
  page,
}) => {
  await installFakeBackend(page, { console: () => [] });
  await openTestnetConsole(page);

  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('connecting');
  await expect(statusBar(page).getByText('⚠')).toHaveCount(0);
  await expectHint(page, openButton(page), 'Connecting to the backend. The first console message enables this control.');
  await tick(page, 9);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('connecting');

  await tick(page, 1);
  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('lost contact');
  await expect(statusBar(page).getByText('⚠')).toHaveCount(1);
});

test('demo#6 the first console message enables the open button', async ({ page }) => {
  await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);

  await expect(statusBar(page).getByTestId('maintainer-state')).toHaveText('low');
  await expect(openButton(page)).toBeEnabled();
});

test('demo#7 the round history of a testnet table page shows the round, the skip and the seat removal of the recent events', async ({ page }) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  await expect(playerRow(page, 'Alice')).toBeVisible();
  const [alice = '', bob = ''] = backend.addresses();

  backend.sendState(
    TABLE_A,
    stateMessage({
      events: [
        ...playedRound({ lt: 10, roundId: 2, player: alice, gate1: 1, gate2: 12, hitCard: 5, bet: 1_000_000_000n }),
        skippedTurn(12, bob),
        timeoutRemoval(13, bob),
      ],
    }),
  );

  const entries = page.getByTestId('history-entry');
  await expect(entries).toHaveCount(3);
  await expect(entries.nth(0)).toHaveAttribute('data-kind', 'removal');
  await expect(entries.nth(0)).toHaveAttribute('data-player', 'Bob');
  await expect(entries.nth(1)).toHaveAttribute('data-kind', 'skip');
  await expect(entries.nth(1)).toHaveAttribute('data-player', 'Bob');
  await expect(entries.nth(2)).toHaveAttribute('data-kind', 'round');
  await expect(entries.nth(2)).toHaveAttribute('data-round-id', '2');
  await expect(entries.nth(2)).toHaveAttribute('data-player', 'Alice');
  await expect(entries.nth(2)).toHaveAttribute('data-outcome', 'win');
});

// A seated player whose key is not in this browser: the address is no wallet of the console.
const UNKNOWN = `0:${'1'.repeat(64)}`;
const UNKNOWN_SHORT = shortAddress(UNKNOWN);
const UNKNOWN_HINT = `This browser has no key for ${UNKNOWN_SHORT}. The browser that holds the key can act for this player.`;

test('demo#7 unknown player in the round history shows the short address, and the Outcome cell is in view at 1280 x 800', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  await expect(page.getByTestId('next-step')).toBeVisible();
  expect(backend.addresses()).toHaveLength(5);

  backend.sendState(
    TABLE_A,
    stateMessage({ events: playedRound({ lt: 10, roundId: 2, player: UNKNOWN, gate1: 1, gate2: 12, hitCard: 5, bet: 1_000_000_000n }) }),
  );

  const entry = page.getByTestId('history-entry');
  await expect(entry).toHaveCount(1);
  await expect(entry.locator('td').nth(1)).toHaveText(UNKNOWN_SHORT);
  await expect(entry.locator('td').nth(6)).toHaveText('win');
  await expect(entry.locator('td').nth(6)).toBeInViewport({ ratio: 1 });
  await expect(entry.locator('td').nth(7)).toBeInViewport({ ratio: 1 });
});

/** A state message of TABLE_A with an unknown player on turn, a balance of 30 DGS for the player and Alice seated. */
const unknownOnTurn = (alice: string, blockTime: number): ReturnType<typeof stateMessage> =>
  stateMessage({
    blockTime,
    table: tableState({
      seats: [
        { seatKey: 1, player: UNKNOWN, paid: true, pendingSkip: false, timeoutCount: 0 },
        { seatKey: 2, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 },
      ],
      balances: [
        { player: UNKNOWN, balance: '30000000000' },
        { player: alice, balance: '50000000000' },
      ],
      pot: '2000000000',
      turn: { seatKey: 1, player: UNKNOWN, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
    }),
  });

test('demo#3 seated player with no key shows a row with the short address and the table balance, and a card with that balance and no enabled action', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  const [alice = ''] = backend.addresses();

  backend.sendState(TABLE_A, unknownOnTurn(alice, START_MS));

  const row = playerRow(page, UNKNOWN);
  await expect(row).toBeVisible();
  await expect(row).toContainText(UNKNOWN_SHORT);
  await expect(row.getByTestId(`table-balance-${UNKNOWN}`)).toContainText('30.00');
  await expect(row.getByRole('button')).toHaveCount(0);
  await expect(row.getByTestId(`wallet-balance-${UNKNOWN}`)).toHaveCount(0);
  await expect(row.getByTestId(`ton-balance-${UNKNOWN}`)).toHaveCount(0);
  await expect(page.getByTestId(`ring-seat-${UNKNOWN}`)).toContainText(UNKNOWN_SHORT);
  await expect(page.getByTestId('turn-player')).toHaveText(UNKNOWN_SHORT);
  await expect(page.getByTestId('next-step')).toContainText(`Shoot or Pass for ${UNKNOWN_SHORT}.`);
  await expect(page.getByTestId('next-step').getByTitle(UNKNOWN)).toHaveText(UNKNOWN_SHORT);
  await expect(row.getByTestId('turn-label')).toContainText('on turn');
  await expect(page.getByTestId('readout-balance')).toHaveText('30.00');
  await expect(page.getByTestId('readout-balance')).not.toHaveText('0.00');
  const card = page.getByTestId('on-turn-card');
  await expectHint(page, card.getByRole('button', { name: 'Shoot', exact: true }), UNKNOWN_HINT);
  await expectHint(page, card.getByRole('button', { name: 'Pass', exact: true }), UNKNOWN_HINT);
  expect(backend.relayed).toEqual([]);
});

test('demo#3 the lobby state cell of a table with an unknown player on turn shows the short address, with the full address in the title', async ({ page }) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  const [alice = ''] = backend.addresses();
  backend.sendState(TABLE_A, unknownOnTurn(alice, START_MS));
  await expect(page.getByTestId('turn-player')).toHaveText(UNKNOWN_SHORT);

  await page.evaluate(() => {
    window.location.hash = '#/';
  });

  const state = page.getByTestId(`table-state-${TABLE_A}`);
  await expect(state).toHaveText(`${UNKNOWN_SHORT} on turn`);
  await expect(state.getByTitle(UNKNOWN)).toHaveText(UNKNOWN_SHORT);
});

test('demo#3 clear keys while a player of this browser is on turn turns that player into an unknown player with disabled Shoot and Pass', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  const [alice = '', bob = ''] = backend.addresses();
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS));
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  const card = page.getByTestId('on-turn-card');
  await expect(card.getByRole('button', { name: 'Shoot', exact: true })).toBeEnabled();

  // The Test keys panel is on the lobby page.
  await gotoLobby(page);
  await page.getByRole('button', { name: 'Clear keys' }).click();
  await page.getByRole('button', { name: 'Clear the keys' }).click();
  await expect.poll(() => backend.addresses()).not.toContain(alice);
  await gotoTable(page, TABLE_A);
  // The table sockets open again after the clear. The table still seats the old addresses of Alice and Bob.
  backend.sendState(TABLE_A, aliceOnTurn([alice, bob], START_MS));

  const aliceShort = shortAddress(alice);
  await expect(page.getByTestId('turn-player')).toHaveText(aliceShort);
  await expect(page.getByTestId(`ring-seat-${alice}`)).toContainText(aliceShort);
  await expect(page.getByTestId(`ring-seat-${bob}`)).toContainText(shortAddress(bob));
  await expectHint(
    page,
    card.getByRole('button', { name: 'Shoot', exact: true }),
    `This browser has no key for ${aliceShort}. The browser that holds the key can act for this player.`,
  );
  await expect(card.getByRole('button', { name: 'Pass', exact: true })).toHaveAttribute('aria-disabled', 'true');
});

// Two ShortTurn removals in the state message of table A: two waiting screens, so the card shows the
// removal screen and the lag line.
const twoRemovals = (bob: string, carol: string) => stateMessage({ events: [shortTurnRemoval(10, bob), shortTurnRemoval(11, carol)] });

test('demo#7 a table page that opens before the first state message shows no waiting screen and no lag line for the recent events of that message', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { ...READY_TABLES, [TABLE_A]: { states: [] } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  await expect(page.getByTestId('table-reading')).toBeVisible();
  const [, bob = '', carol = ''] = backend.addresses();

  backend.sendState(TABLE_A, twoRemovals(bob, carol));

  await expect(page.getByTestId('history-entry')).toHaveCount(2);
  await expect(page.getByTestId('next-step')).toBeVisible();
  await expect(page.getByTestId('removal-screen')).toHaveCount(0);
  await expect(page.getByTestId('lag-line')).toHaveCount(0);
});

test('demo#7 seat removals in a state message after the first one show the waiting screen and the lag line', async ({ page }) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithWallets(addresses)], tables: READY_TABLES });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  await expect(page.getByTestId('next-step')).toBeVisible();
  const [, bob = '', carol = ''] = backend.addresses();

  backend.sendState(TABLE_A, twoRemovals(bob, carol));

  await expect(page.getByTestId('history-entry')).toHaveCount(2);
  await expect(page.getByTestId('removal-screen')).toBeVisible();
  await expect(page.getByTestId('lag-line')).toBeVisible();
});

test('demo#8 a table WebSocket that closes with 4001 shows R4 TableReadFailed on the table page, and the reaction clears after the next connect gives a state message', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { ...READY_TABLES, [TABLE_A]: { states: [], close: { code: 4001, reason: 'readFailed' }, reopen: { states: [stateMessage()] } } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);

  await expectReaction(page, 'table-read-failed', {
    code: 'R4 TableReadFailed',
    why: 'The backend could not read the table from the chain, also after its tries.',
    fix: 'Wait: the console connects again in 10 s. When this repeats, check that the backend runs and that the TON HTTP API answers.',
  });
  await tick(page, 9);
  expect(backend.tableOpens(TABLE_A)).toBe(1);
  await expect(page.getByTestId('table-read-failed')).toBeVisible();

  await tick(page, 1);
  await expect.poll(() => backend.tableOpens(TABLE_A)).toBe(2);
  await expect(page.getByTestId('table-read-failed')).toHaveCount(0);
  await expect(page.getByTestId('pot-blind')).toHaveText('1.00');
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

/** A state message of TABLE_A with Alice on turn: the first hello address, a turn deadline 30 s after the start. */
const aliceOnTurn = (addresses: readonly string[], blockTime: number, events: readonly TableEventMessage[] = []): ReturnType<typeof stateMessage> => {
  const [alice = '', bob = ''] = addresses;

  return stateMessage({
    blockTime,
    events,
    table: tableState({
      seats: [
        { seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 },
        { seatKey: 2, player: bob, paid: true, pendingSkip: false, timeoutCount: 0 },
      ],
      balances: [
        { player: alice, balance: '50000000000' },
        { player: bob, balance: '50000000000' },
      ],
      pot: '2000000000',
      turn: { seatKey: 1, player: alice, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
    }),
  });
};

test('demo#6 table channel drop and reconnect: the item, rule 0 and the countdown show the drop, Pass and Shoot stay enabled, and the next state message shows table live', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { [TABLE_A]: { states: [stateMessage()], reopen: { states: [] } }, [TABLE_B]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS));
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table live');

  await backend.closeTable(TABLE_A, 1006);

  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('⚠ table offline · last update 12:00:00');
  await expect(page.getByTestId('next-step')).toContainText('⚠ The table connection dropped at 12:00:00.');
  await expect(page.getByTestId('readout-deadline')).toHaveText('≤ 30 s left');
  const card = page.getByTestId('on-turn-card');
  await expect(card.getByRole('button', { name: 'Pass', exact: true })).toBeEnabled();
  await expect(card.getByRole('button', { name: 'Shoot', exact: true })).toBeEnabled();

  await tick(page, 10);
  await expect.poll(() => backend.tableOpens(TABLE_A)).toBe(2);
  await expect(statusBar(page).getByTestId('table-channel')).toContainText('table offline');
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS + 10_000));

  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table live');
  await expect(page.getByTestId('next-step')).not.toContainText('The table connection dropped');
  await expect(page.getByTestId('readout-deadline')).toHaveText('20 s left');
});

test('demo#6 table channel drop before the first update shows "no update yet" in the status bar', async ({ page }) => {
  await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { [TABLE_A]: { states: [], close: { code: 1006, reason: 'dropped' } }, [TABLE_B]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);

  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('⚠ table offline · no update yet');
});

test('demo#6 console channel drop and reconnect: the item shows the drop on the lobby page and the table page, then backend live', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: READY_TABLES,
  });
  await openTestnetConsole(page);
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend live');

  await backend.closeConsole(1006);

  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('⚠ backend offline · last update 12:00:00');
  await gotoTable(page, TABLE_A);
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('⚠ backend offline · last update 12:00:00');
  await gotoLobby(page);
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('⚠ backend offline · last update 12:00:00');

  await tick(page, 10);

  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend live');
});

/** The marks of old values (demo.md *Status bar*, **Old values**) around `value` or inside it. A table cell holds its mark inside. */
const staleMark = (value: Locator): Locator => value.locator('xpath=(ancestor-or-self::*|descendant::*)[@data-stale="true"]');

const expectStale = async (value: Locator, stale: boolean): Promise<void> => {
  if (stale) {
    await expect(staleMark(value).first()).toBeAttached();
  } else {
    await expect(staleMark(value)).toHaveCount(0);
  }
};

test('demo#6 old table values are muted while the table channel is offline, and the next state message returns them to the normal color', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { [TABLE_A]: { states: [stateMessage()], reopen: { states: [] } }, [TABLE_B]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS));
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  const values = (): Locator[] => [
    page.getByTestId('readout-balance'),
    page.getByTestId('readout-pot'),
    page.getByTestId('readout-wallet'),
    page.getByTestId('readout-deadline'),
    page.getByTestId('pot-size'),
    page.getByTestId('table-balance-Alice'),
    page.getByTestId('ring-balance-Alice'),
    statusBar(page).getByTestId('timeout-state'),
    statusBar(page).getByTestId('last-timeout'),
    page.getByTestId('turn-label').getByRole('timer'),
  ];
  await page.getByTestId('ring-seat-Alice').hover();
  for (const value of values()) {
    await expectStale(value, false);
  }

  await backend.closeTable(TABLE_A, 1006);

  await expect(statusBar(page).getByTestId('table-channel')).toContainText('table offline');
  // The pointer can have left the seat while the page re-rendered, so it enters again.
  await page.getByTestId('ring-seat-Alice').hover();
  await expect(page.getByTestId('ring-balance-Alice')).toBeVisible();
  for (const value of values()) {
    await expectStale(value, true);
  }
  await expect(page.getByTestId('turn-label').getByRole('timer')).toHaveText('≤ 30 s left');
  await expectStale(page.getByTestId('wallet-balance-Alice'), false);
  await expectStale(statusBar(page).getByTestId('maintainer-ton'), false);

  await tick(page, 31);
  const overlay = page.getByTestId('timeout-overlay');
  await expect(overlay).toContainText('The console waits for the Timeout of the maintainer.');
  await expectStale(overlay.getByText("turn is expired."), true);
  await expectStale(overlay.getByText('The console waits for the Timeout of the maintainer.'), true);

  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS + 31_000));

  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table live');
  await expect(overlay).toBeVisible();
  await expectStale(overlay.getByText("turn is expired."), false);
  await expectStale(page.getByTestId('pot-size'), false);
  await expectStale(statusBar(page).getByTestId('timeout-state'), false);
});

test('demo#6 old console values are muted while the console channel is offline, and the next console message returns them to the normal color', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: READY_TABLES,
  });
  await openTestnetConsole(page);
  const row = page.getByTestId(`table-row-${TABLE_A}`);
  const lobbyValues = (): Locator[] => [
    page.getByTestId('wallet-ton-Alice'),
    page.getByTestId('wallet-dgs-Alice'),
    statusBar(page).getByTestId('maintainer-ton'),
    statusBar(page).getByTestId('maintainer-sent'),
    page.getByRole('combobox', { name: 'Opener' }),
    ...[2, 3, 4, 5, 6, 7].map((column) => row.locator('td').nth(column)),
  ];
  for (const value of lobbyValues()) {
    await expectStale(value, false);
  }

  await backend.closeConsole(1006);

  await expect(statusBar(page).getByTestId('console-channel')).toContainText('backend offline');
  for (const value of lobbyValues()) {
    await expectStale(value, true);
  }
  await expectStale(statusBar(page).getByTestId('maintainer-state'), false);
  await gotoTable(page, TABLE_A);
  await expectStale(page.getByTestId('wallet-balance-Alice'), true);
  await expectStale(page.getByTestId('ton-balance-Alice'), true);
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS));
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expectStale(page.getByTestId('readout-wallet'), true);
  await expectStale(page.getByTestId('readout-balance'), false);
  await expectStale(page.getByTestId('table-balance-Alice'), false);
  await expectStale(page.getByTestId('pot-size'), false);
  const popover = await openMoveDgs(page, 'Alice', 'Deposit');
  await expectStale(popover.getByText('In wallet:').locator('..'), true);
  await popover.getByRole('radio', { name: 'Withdraw' }).click();
  await expectStale(popover.getByText('In table:').locator('..'), false);
  await page.keyboard.press('Escape');

  await tick(page, 10);

  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend live');
  await expectStale(page.getByTestId('wallet-balance-Alice'), false);
  await expectStale(page.getByTestId('ton-balance-Alice'), false);
  await expectStale(page.getByTestId('readout-wallet'), false);
  await expectStale(statusBar(page).getByTestId('maintainer-ton'), false);
});

test('demo#6 both channels drop while a waiting screen shows: the Next step line shows the drop text and then the rule 1 text with "≤ <s> s left", and both status items show offline', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { [TABLE_A]: { states: [stateMessage()], reopen: { states: [] } }, [TABLE_B]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  await expect(playerRow(page, 'Alice')).toBeVisible();
  const [, bob = ''] = backend.addresses();
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS, [shortTurnRemoval(10, bob)]));
  await expect(page.getByTestId('removal-screen')).toBeVisible();
  const line = page.getByTestId('next-step');
  await expect(line).toContainText("Alice's turn runs · 30 s left.");

  await backend.closeTable(TABLE_A, 1006);
  await backend.closeConsole(1006);

  await expect(line).toHaveText(
    /^⚠ The table connection dropped at 12:00:00\. The console connects again\. The turn, the time left, the balances and the Timeout state can be old\. Alice's turn runs · ≤ 30 s left\. /,
  );
  await expect(line.getByRole('timer')).toHaveText('≤ 30 s left');
  await expectStale(line.getByRole('timer'), true);
  await expect(statusBar(page).getByTestId('table-channel')).toContainText('table offline');
  await expect(statusBar(page).getByTestId('console-channel')).toContainText('backend offline');
  await expect(page.getByTestId('removal-screen')).toBeVisible();
});

const READING_WALLET = 'Reading the wallet…';
const MAX_UNREAD = 'The console did not read this balance yet. The first read enables Max.';

/** Moves the pointer onto the hint holder of a value and checks the hint text. */
const expectWalletHint = async (page: Page, value: Locator): Promise<void> => {
  await value.locator('xpath=ancestor::*[@data-hint][1]').hover();
  await expect(page.getByRole('tooltip')).toHaveText(READING_WALLET);
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
};

test('demo#12 first load: before the first console message the lobby shows "reading the chain…", a dash with the hint in each wallet row and in the opener select, and the first console message with no table shows the empty list text', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, { console: () => [] });
  await openTestnetConsole(page);

  await expect(page.getByTestId('tables-reading')).toHaveText('reading the chain…');
  await Promise.all(
    PLAYERS.map(async (name) => {
      await expect(page.getByTestId(`wallet-ton-${name}`)).toHaveText('—');
      await expect(page.getByTestId(`wallet-dgs-${name}`)).toHaveText('—');
    }),
  );
  await expectWalletHint(page, page.getByTestId('wallet-ton-Alice'));
  await expectWalletHint(page, page.getByTestId('wallet-dgs-Alice'));
  await expect(page.getByTestId('open-form').getByRole('combobox')).toContainText('Alice · — TON');
  await expect(page.getByTestId('tables-empty')).toHaveCount(0);

  backend.sendConsole(consoleMessage({ tables: [] }));

  await expect(page.getByTestId('tables-empty')).toHaveText('No table on the chain. Open one with the form below.');
  await expect(page.getByTestId('tables-reading')).toHaveCount(0);
});

test('demo#12 first load: the State column shows "reading…" before the first state message, also while the read fails with R4, and a table that is not ready shows "not ready"', async ({
  page,
}) => {
  const notReady = stateMessage({ tableStatus: 'notReady', config: null, version: { major: 0, minor: 0, patch: 0 } });
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithWallets(addresses)],
    tables: { [TABLE_A]: { states: [], close: { code: 4001, reason: 'readFailed' } }, [TABLE_B]: { states: [] } },
  });
  await openTestnetConsole(page);

  await expect(page.getByTestId(`table-state-${TABLE_A}`)).toHaveText('reading…');
  await expect(page.getByTestId(`table-state-${TABLE_B}`)).toHaveText('reading…');
  await expect(page.getByTestId('tables-reading')).toHaveCount(0);

  backend.sendState(TABLE_B, notReady);

  await expect(page.getByTestId(`table-state-${TABLE_B}`)).toHaveText('not ready');
  await expect(page.getByTestId(`table-state-${TABLE_A}`)).toHaveText('reading…');
});

test('demo#12 first load: a table page shows "Reading table <address>…" before the console message and before the state message, and the chain has no table only after a table list without it', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, { console: () => [], tables: { [TABLE_A]: { states: [] } } });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);

  await expect(page.getByTestId('table-reading')).toHaveText(`Reading table ${shortAddress(TABLE_A)}…`);
  await expect(page.getByText('The chain has no table')).toHaveCount(0);
  await expect(page.getByText('not ready')).toHaveCount(0);

  backend.sendConsole(consoleMessage({ tables: [TABLE_A] }));

  await expect(page.getByTestId('table-reading')).toHaveText(`Reading table ${shortAddress(TABLE_A)}…`);
  await expect(page.getByText('The chain has no table')).toHaveCount(0);
  await expect(page.getByText('not ready')).toHaveCount(0);

  backend.sendState(TABLE_A, stateMessage());

  await expect(page.getByTestId('pot-blind')).toHaveText('1.00');
  await expect(page.getByTestId('table-reading')).toHaveCount(0);

  await gotoTable(page, TABLE_B);

  await expect(page.getByText(`The chain has no table at ${TABLE_B}.`)).toBeVisible();
});

test('demo#12 first load: a wallet that the console message does not hold shows a dash with the hint in the wallet popover and in the Wallet readout of the on-turn card', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, {
    console: () => [consoleMessage({ tables: [TABLE_A] })],
    tables: { [TABLE_A]: { states: [] } },
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);
  backend.sendState(TABLE_A, aliceOnTurn(backend.addresses(), START_MS));

  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await expect(playerRow(page, 'Alice').getByTestId('wallet-balance-Alice')).toContainText('—');
  await expect(playerRow(page, 'Alice').getByTestId('ton-balance-Alice')).toHaveText('—');
  await expectWalletHint(page, playerRow(page, 'Alice').getByTestId('ton-balance-Alice'));
  // The readout is not a control, so its dash has the hint on a hover only.
  await expectWalletHint(page, playerRow(page, 'Alice').getByTestId('wallet-balance-Alice'));
  const popover = await openMoveDgs(page, 'Alice', 'Deposit');
  await expect(popover).toContainText('In wallet: —');
  await expectHint(page, popover.getByRole('button', { name: 'Max' }), MAX_UNREAD);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('readout-wallet')).toHaveText('—');
  await expectWalletHint(page, page.getByTestId('readout-wallet'));
});

test('demo#12 first load: with the console channel offline, a wallet dash is no old value and shows in the normal color', async ({ page }) => {
  const backend = await installFakeBackend(page, {
    console: () => [consoleMessage({ tables: [TABLE_A] })],
    tables: { [TABLE_A]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await backend.closeConsole(1006);
  await expect(statusBar(page).getByTestId('console-channel')).toContainText('offline');

  await expect(page.getByTestId('wallet-ton-Alice')).toHaveText('—');
  await expect(page.locator('[data-stale="true"]').filter({ hasText: '—' })).toHaveCount(0);

  await gotoTable(page, TABLE_A);

  await expect(playerRow(page, 'Alice').getByTestId('wallet-balance-Alice')).toContainText('—');
  await expect(page.locator('[data-stale="true"]').filter({ hasText: '—' })).toHaveCount(0);
});
