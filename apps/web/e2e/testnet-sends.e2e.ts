import type { Locator, Page } from '@playwright/test';
import type { ConsoleMessage, OpenResultMessage } from '@stdg/backend-api';
import { skippedTurn } from '../src/chain/testnet/fake-events';
import { TABLE_A, TABLE_B, consoleMessage, stateMessage, tableState } from '../src/chain/testnet/fake-messages';
import { START_TIME, openConsole, tick } from './support/console';
import { clickScreensUntil } from './support/flow';
import { CLIENT_VERSION, installFakeBackend, openTestnetConsole, seqnoOf } from './support/fake-backend';
import type { FakeBackend, FakeBackendScript, FakeTableScript } from './support/fake-backend';
import { openButton, openTable } from './support/lobby';
import { formatClock } from '../src/game/format';
import { expectHint, expectReaction, openMoveDgs } from './support/reaction';
import { openTestTable, playerRow, seatTwo } from './support/table';
import { expect, test } from './support/test';

const KEYS_ITEM = 'stdg.testKeys';
const START_MS = START_TIME.getTime();
const WARNING = 'These keys are test keys. They must never hold real money.';
const CONFIRMATION = '⚠ Clear the 5 keys? The wallets and their TON and DGS are lost for this browser. Export the keys first to keep them.';
const UNREADABLE_HINT = 'The test keys in this browser are unreadable. Press "Clear keys" in the Test keys panel.';
const MESSAGE_EXPIRY_SECONDS = 60;
const EXPIRY_GRACE_SECONDS = 10;
const RELAY_LIMIT_SECONDS = 10;

/** A console message with table A, and a wallet entry with 10 TON for each hello address. Alice has the seqno 7. */
const consoleWithSeqno7 = (addresses: readonly string[], openResults: readonly OpenResultMessage[] = []): ConsoleMessage =>
  consoleMessage({
    tables: [TABLE_A, TABLE_B],
    openResults,
    wallets: addresses.map((address, index) => ({ address, seqno: index === 0 ? 7 : 0, ton: '10000000000', dgs: '0' })),
  });

const gotoTable = async (page: Page, table: string): Promise<void> => {
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, table);
  await expect(playerRow(page, 'Alice')).toBeVisible();
};

const openTableA = async (
  page: Page,
  relay?: FakeBackendScript['relay'],
  tables: Readonly<Record<string, FakeTableScript>> = {},
): Promise<FakeBackend> => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithSeqno7(addresses)],
    tables: { [TABLE_A]: { states: [stateMessage()] }, [TABLE_B]: { states: [stateMessage()] }, ...tables },
    relay,
  });
  await openTestnetConsole(page);
  await gotoTable(page, TABLE_A);

  return backend;
};

const pressRow = async (page: Page, player: string, action: string): Promise<void> => {
  await playerRow(page, player).getByRole('button', { name: action, exact: true }).click();
};

/** The addresses of the 5 wallet rows of the lobby page. */
const walletAddresses = async (page: Page): Promise<readonly string[]> =>
  page.locator('[data-testid^="wallet-row-"] [title]').evaluateAll((spans) => spans.map((span) => span.getAttribute('title') ?? ''));

test('demo#3 a console message with seqno 7 and a Join then a Leave give 2 signed BOCs with seqnos 7 and 8', async ({ page }) => {
  const backend = await openTableA(page);

  await pressRow(page, 'Alice', 'Join');
  await expect.poll(() => backend.relayed.length).toBe(1);
  // The seat button of Alice stays Join while her Join is pending. The event of the Join with its relay hash ends it, and the seat button shows Leave.
  const [alice = ''] = backend.addresses();
  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({ seats: [{ seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 }] }),
      events: [{ ...skippedTurn(10, alice), hash: backend.hashes[0] ?? '' }],
    }),
  );
  await expect(page.getByTestId('seat-button-Alice')).toHaveText('Leave');
  await pressRow(page, 'Alice', 'Leave');
  await expect.poll(() => backend.relayed.length).toBe(2);

  expect(backend.relayed.map(seqnoOf)).toEqual([7, 8]);
});

test('demo#3 a Join gives one signed BOC to the fake backend and no request to a different address', async ({ page }) => {
  const backend = await openTableA(page);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') {
      posts.push(new URL(request.url()).pathname);
    }
  });

  await pressRow(page, 'Alice', 'Join');
  await expect.poll(() => backend.relayed.length).toBe(1);

  expect(posts).toEqual(['/relay']);
  expect(backend.relayed).toHaveLength(1);
});

test('demo#1 the wallet addresses stay the same after a reload, a clear empties localStorage and gives new addresses, and the lobby page shows the warning', async ({
  page,
}) => {
  await installFakeBackend(page, { console: (addresses) => [consoleMessage({ tables: [], wallets: addresses.map((address) => ({ address, seqno: 0, ton: '0', dgs: '0' })) })] });
  await openTestnetConsole(page);
  await expect(page.getByText(WARNING)).toBeVisible();
  const first = await walletAddresses(page);

  await page.reload();
  await expect(page.getByTestId('status-bar')).toBeVisible();
  expect(await walletAddresses(page)).toEqual(first);
  // The keys item at the unload of the clear goes to sessionStorage, which keeps it over the reload.
  await page.evaluate((item) => {
    window.addEventListener('beforeunload', () => {
      sessionStorage.setItem('keysAtUnload', String(localStorage.getItem(item)));
    });
  }, KEYS_ITEM);
  await page.getByRole('button', { name: 'Clear keys' }).click();
  await page.getByRole('button', { name: 'Clear the keys' }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('keysAtUnload'))).toBe('null');

  await expect(page.getByText(WARNING)).toBeVisible();
  await expect.poll(async () => (await walletAddresses(page)).length).toBe(5);
  const second = await walletAddresses(page);
  expect(second.filter((address) => first.includes(address))).toEqual([]);
});

test('demo#1 demo#8 case 43: one click on Clear keys keeps the 5 keys and asks, Cancel and Esc keep them, Export keys exports, Clear the keys clears', async ({ page }) => {
  await installFakeBackend(page, { console: () => [] });
  await openTestnetConsole(page);
  const panel = page.getByTestId('test-keys');
  const keysItem = (): Promise<string | null> => page.evaluate((item) => localStorage.getItem(item), KEYS_ITEM);
  const before = await keysItem();
  expect(before).not.toBeNull();

  await page.getByRole('button', { name: 'Clear keys' }).click();
  await expect(panel).toContainText(CONFIRMATION);
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Export keys' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear the keys' })).toBeVisible();
  expect(await keysItem()).toBe(before);

  await page.getByRole('button', { name: 'Export keys' }).click();
  await expect(page.getByTestId('test-keys-export')).toBeVisible();
  await expect(panel).toContainText(CONFIRMATION);

  await page.keyboard.press('Escape');
  await expect(panel).not.toContainText(CONFIRMATION);
  await expect(page.getByRole('button', { name: 'Clear keys' })).toBeVisible();
  expect(await keysItem()).toBe(before);

  await page.getByRole('button', { name: 'Clear keys' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel).not.toContainText(CONFIRMATION);
  expect(await keysItem()).toBe(before);

  await page.getByRole('button', { name: 'Clear keys' }).click();
  await page.getByRole('button', { name: 'Clear the keys' }).click();
  await expect.poll(async () => (await walletAddresses(page)).length).toBe(5);
  expect(await keysItem()).not.toBe(before);
});

test('demo#1 keys of an older format in localStorage show the unreadable report and the clear, and the clear gives 5 new wallets', async ({ page }) => {
  await page.addInitScript((item) => {
    if (sessionStorage.getItem('olderKeysSet') === null) {
      sessionStorage.setItem('olderKeysSet', 'yes');
      localStorage.setItem(item, JSON.stringify({ secretKeys: ['00'] }));
    }
  }, KEYS_ITEM);
  await installFakeBackend(page, { console: (addresses) => [consoleMessage({ tables: [], wallets: addresses.map((address) => ({ address, seqno: 0, ton: '0', dgs: '0' })) })] });
  await openTestnetConsole(page);

  await expect(page.getByTestId('test-keys-unreadable')).toBeVisible();
  expect(await walletAddresses(page)).toEqual([]);
  await expectHint(page, openButton(page), UNREADABLE_HINT);
  await page.getByRole('button', { name: 'Clear keys' }).click();

  await expect.poll(async () => (await walletAddresses(page)).length).toBe(5);
  await expect(page.getByTestId('test-keys-unreadable')).toHaveCount(0);
});

test('demo#1 demo#8 case 45: with unreadable stored keys, Shoot and Pass of the card for a player with no key show the unreadable-keys hint, and the row has no action', async ({ page }) => {
  const stranger = `0:${'1'.repeat(64)}`;
  await page.addInitScript((item) => {
    if (sessionStorage.getItem('olderKeysSet') === null) {
      sessionStorage.setItem('olderKeysSet', 'yes');
      localStorage.setItem(item, JSON.stringify({ secretKeys: ['00'] }));
    }
  }, KEYS_ITEM);
  const seated = stateMessage({
    table: tableState({
      seats: [{ seatKey: 1, player: stranger, paid: true, pendingSkip: false, timeoutCount: 0 }],
      balances: [{ player: stranger, balance: '30000000000' }],
      pot: '1000000000',
      turn: { seatKey: 1, player: stranger, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
    }),
  });
  const backend = await installFakeBackend(page, {
    console: () => [consoleMessage({ tables: [TABLE_A], wallets: [] })],
    tables: { [TABLE_A]: { states: [seated] } },
  });
  await openTestnetConsole(page);
  await expect(page.getByTestId('test-keys-unreadable')).toBeVisible();
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);

  await expect(playerRow(page, stranger).getByRole('button')).toHaveCount(0);
  const card = page.getByTestId('on-turn-card');
  await expectHint(page, card.getByRole('button', { name: 'Shoot', exact: true }), UNREADABLE_HINT);
  await expectHint(page, card.getByRole('button', { name: 'Pass', exact: true }), UNREADABLE_HINT);
  expect(backend.relayed).toEqual([]);
});

test('demo#1 the export of the keys shows the 5 friendly testnet addresses of the wallets', async ({ page }) => {
  await installFakeBackend(page, { console: () => [] });
  await openTestnetConsole(page);

  await page.getByRole('button', { name: 'Export keys' }).click();

  const exported: { readonly wallets: readonly { readonly address: string }[] } = JSON.parse(await page.getByTestId('test-keys-export').inputValue());
  expect(exported.wallets).toHaveLength(5);
  exported.wallets.forEach(({ address }) => {
    expect(address.startsWith('0Q')).toBe(true);
  });
});

test('demo#8 a relay refusal shows R1 RelayRefused with the reason, an unreachable relay shows R2 BackendUnreachable, and a backend of a different MAJOR.MINOR shows -1 BackendVersionMismatch with no send', async ({
  page,
}) => {
  const [major = '', minor = ''] = CLIENT_VERSION.split('.');
  const consoleVersion = `${major}.${minor}`;
  const backendVersion = `${major}.${Number(minor) + 1}`;
  const backend = await openTableA(page, { refuse: 'a message goes to an address that is not a contract of this game' }, {
    [TABLE_B]: { version: `${backendVersion}.0`, states: [stateMessage()] },
  });

  await pressRow(page, 'Alice', 'Join');
  await expectReaction(page, 'row-result-Alice', {
    code: 'R1 RelayRefused',
    why: 'The relay of the backend refused the message: a message goes to an address that is not a contract of this game.',
    fix: 'Report it as a defect, with the reason.',
  });
  backend.setRelay('unreachable');
  await pressRow(page, 'Alice', 'Join');
  await expectReaction(page, 'row-result-Alice', {
    code: 'R2 BackendUnreachable',
    why: 'The console could not reach the relay of the backend, or the relay gave no answer within 10 s.',
    fix: 'Check that the backend runs and that this browser has a network connection. Then act again.',
  });
  const relayedBefore = backend.relayed.length;
  await gotoTable(page, TABLE_B);
  await pressRow(page, 'Alice', 'Join');

  await expectReaction(page, 'row-result-Alice', {
    code: '-1 BackendVersionMismatch',
    why: `The backend has version ${backendVersion}. The console has version ${consoleVersion}. The console sends no action of a player wallet through a backend with a different MAJOR.MINOR.`,
    fix: `Use a backend of version ${consoleVersion}. Or use a console build of version ${backendVersion}.`,
  });
  expect(backend.relayed).toHaveLength(relayedBefore);
});

test('demo#12 a hung relay blocks no other send: after 10 s the Join of Alice shows R2 BackendUnreachable and the Join of Bob goes to the relay', async ({
  page,
}) => {
  const backend = await openTableA(page, 'hang');

  await pressRow(page, 'Alice', 'Join');
  await expect.poll(() => backend.relayed.length).toBe(1);
  await pressRow(page, 'Bob', 'Join');
  await tick(page, RELAY_LIMIT_SECONDS - 1);
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  expect(backend.relayed).toHaveLength(1);
  backend.setRelay('accept');
  await tick(page, 1);

  await expectReaction(page, 'row-result-Alice', {
    code: 'R2 BackendUnreachable',
    why: 'The console could not reach the relay of the backend, or the relay gave no answer within 10 s.',
    fix: 'Check that the backend runs and that this browser has a network connection. Then act again.',
  });
  await expect.poll(() => backend.relayed.length).toBe(2);
});

test('demo#8 a refused transaction with the relay hash of a Join ends the pending Join with 1203 JoinBelowBlind', async ({ page }) => {
  const backend = await openTableA(page);
  await pressRow(page, 'Alice', 'Join');
  await expect.poll(() => backend.hashes.length).toBe(1);
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  const [alice = ''] = backend.addresses();

  backend.sendState(TABLE_A, stateMessage({ refused: [{ sender: alice, exitCode: 1203, hash: backend.hashes[0] ?? '' }] }));

  await expect(page.getByTestId('row-result-Alice')).toHaveText('1203 JoinBelowBlind');
  await expect(page.getByTestId('row-result-Alice-why')).toContainText('Alice');
});

/** The seat and the balance of a player, with 50 DGS on the table. */
const seatOf = (player: string, seatKey: number): NonNullable<ReturnType<typeof tableState>['seats']>[number] => ({
  seatKey,
  player,
  paid: true,
  pendingSkip: false,
  timeoutCount: 0,
});
const balanceOfPlayer = (player: string): { readonly player: string; readonly balance: string } => ({ player, balance: '50000000000' });

test('demo#8 case 4: a Leave that reaches the table after a seat removal shows 1201 NotSeated', async ({ page }) => {
  const backend = await openTableA(page);
  const [alice = ''] = backend.addresses();
  backend.sendState(TABLE_A, stateMessage({ table: tableState({ seats: [seatOf(alice, 1)], balances: [balanceOfPlayer(alice)] }) }));
  await expect(page.getByTestId('seat-button-Alice')).toHaveText('Leave');

  await pressRow(page, 'Alice', 'Leave');
  await expect.poll(() => backend.hashes.length).toBe(1);
  backend.sendState(
    TABLE_A,
    stateMessage({ table: tableState({ balances: [balanceOfPlayer(alice)] }), refused: [{ sender: alice, exitCode: 1201, hash: backend.hashes[0] ?? '' }] }),
  );

  await expect(page.getByTestId('row-result-Alice')).toHaveText('1201 NotSeated');
  await expect(page.getByTestId('seat-button-Alice')).toHaveText('Join');
});

test('demo#8 case 6: a card Shoot that reaches the table after a Timeout shows 1301 NotOnTurn', async ({ page }) => {
  const backend = await openTableA(page);
  const [alice = '', bob = ''] = backend.addresses();
  const seats = [seatOf(alice, 1), seatOf(bob, 2)];
  const balances = [balanceOfPlayer(alice), balanceOfPlayer(bob)];
  const turnOf = (player: string, seatKey: number): NonNullable<ReturnType<typeof tableState>['turn']> => ({
    seatKey,
    player,
    gate1: 2,
    gate2: 30,
    deadline: START_MS + 30_000,
  });
  backend.sendState(TABLE_A, stateMessage({ table: tableState({ seats, balances, pot: '2000000000', roundId: '1', turn: turnOf(alice, 1) }) }));
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  await page.getByTestId('on-turn-card').getByRole('button', { name: 'Shoot', exact: true }).click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({ seats, balances, pot: '2000000000', roundId: '2', turn: turnOf(bob, 2) }),
      events: [skippedTurn(10, alice)],
      refused: [{ sender: alice, exitCode: 1301, hash: backend.hashes[0] ?? '' }],
    }),
  );

  const aliceRow = playerRow(page, 'Alice');
  await expect(aliceRow.getByTestId('row-card-Alice')).toContainText('Shoot (card)');
  await expect(aliceRow.getByTestId('row-card-result-Alice')).toHaveText('1301 NotOnTurn');
  await expect(aliceRow.getByTestId('row-card-result-Alice-why')).toContainText('The turn is with Bob, not with Alice.');
});

test('demo#8 case 7: a card Shoot that reaches the table after a seat removal ends the turns shows 1300 NoTurn', async ({ page }) => {
  const backend = await openTableA(page);
  const [alice = '', bob = ''] = backend.addresses();
  const seats = [seatOf(alice, 1), seatOf(bob, 2)];
  const balances = [balanceOfPlayer(alice), balanceOfPlayer(bob)];
  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({
        seats,
        balances,
        pot: '2000000000',
        roundId: '1',
        turn: { seatKey: 1, player: alice, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
      }),
    }),
  );
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  await page.getByTestId('on-turn-card').getByRole('button', { name: 'Shoot', exact: true }).click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({ seats: [seatOf(alice, 1)], balances, roundId: '2' }),
      events: [skippedTurn(10, alice)],
      refused: [{ sender: alice, exitCode: 1300, hash: backend.hashes[0] ?? '' }],
    }),
  );

  const aliceRow = playerRow(page, 'Alice');
  await expect(aliceRow.getByTestId('row-card-result-Alice')).toHaveText('1300 NoTurn');
  await expect(aliceRow.getByTestId('row-card-result-Alice-why')).toContainText('The table has 1 seated players and needs 2.');
});

test('demo#8 a refused transaction with a different hash leaves the Join pending, and an event with its relay hash ends it with ok', async ({ page }) => {
  const backend = await openTableA(page);
  await pressRow(page, 'Alice', 'Join');
  await expect.poll(() => backend.hashes.length).toBe(1);
  const [alice = ''] = backend.addresses();

  // The blind of 2 DGS shows when the page has the state message.
  backend.sendState(
    TABLE_A,
    stateMessage({
      config: { blind: '2000000000', turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 },
      refused: [{ sender: alice, exitCode: 1203, hash: 'ff' }],
    }),
  );
  await expect(page.getByTestId('pot-blind')).toHaveText('2.00');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');

  backend.sendState(TABLE_A, stateMessage({ events: [{ ...skippedTurn(10, alice), hash: backend.hashes[0] ?? '' }] }));

  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
});

test('demo#8 a testnet Deposit above the wallet balance shows 47 BalanceError from a refused transaction with its relay hash, and no R3 follows', async ({
  page,
}) => {
  const backend = await openTableA(page);
  const popover = await openMoveDgs(page, 'Alice', 'Deposit');
  await popover.getByRole('textbox').fill('250');
  await popover.getByTestId('move-dgs-submit').click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  const [alice = ''] = backend.addresses();

  // The jetton wallet of Alice refuses the Deposit before the table gets a message.
  backend.sendState(TABLE_A, stateMessage({ refused: [{ sender: alice, exitCode: 47, hash: backend.hashes[0] ?? '' }] }));
  await expectReaction(popover, 'popover-result', {
    code: '47 BalanceError',
    why: 'The wallet of Alice holds 0.00 DGS. The Deposit asks for 250.00 DGS.',
    fix: 'Deposit 0.00 DGS or less.',
  });
  // 10 s after the expiry time of the message, the reaction stays.
  await tick(page, MESSAGE_EXPIRY_SECONDS + EXPIRY_GRACE_SECONDS);

  await expect(page.getByTestId('row-result-Alice')).toHaveText('47 BalanceError');
});

test('demo#8 a TableDeployBounced with a null exit code shows TableDeployBounced with no code in the result line and the open log', async ({ page }) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithSeqno7(addresses)] });
  await openTestnetConsole(page);
  await expect(openButton(page)).toBeEnabled();

  await openTable(page);
  // The paused clock gives the open the query id of the start time in ms.
  const queryId = String(START_MS);
  await expect.poll(() => backend.relayed.length).toBe(1);
  // The relay request reaches the fake backend before the console waits for the result of the open.
  // Each console message of the backend holds the open results, so the fake backend sends one at each
  // poll until the console shows the result.
  const bounced = consoleWithSeqno7(backend.addresses(), [{ kind: 'bounced', queryId, exitCode: null }]);
  await expect
    .poll(async () => {
      backend.sendConsole(bounced);

      return page.getByTestId('open-result').textContent();
    })
    .toBe('TableDeployBounced');

  await expectReaction(page, 'open-result', {
    code: 'TableDeployBounced',
    why: 'The deploy of the table bounced. The backend could not read the exit code of the failed table transaction.',
    fix: 'Open a new table.',
  });
  await expect(page.getByTestId('open-log').locator(`[data-query-id="${queryId}"]`)).toContainText('TableDeployBounced');
  await expect(page.getByTestId('open-log').locator(`[data-query-id="${queryId}"]`)).not.toContainText('null');
});

test('demo#10 a Timeout between two card actions: the row of Alice keeps "Shoot (card)" with sending, and the Pass of Bob does not replace it', async ({ page }) => {
  const backend = await openTableA(page);
  const [alice = '', bob = ''] = backend.addresses();
  const seats = [
    { seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 },
    { seatKey: 2, player: bob, paid: true, pendingSkip: false, timeoutCount: 0 },
  ];
  const balances = [
    { player: alice, balance: '50000000000' },
    { player: bob, balance: '50000000000' },
  ];
  const turnOf = (player: string, seatKey: number): NonNullable<ReturnType<typeof tableState>['turn']> => ({
    seatKey,
    player,
    gate1: 2,
    gate2: 30,
    deadline: START_MS + 30_000,
  });
  backend.sendState(
    TABLE_A,
    stateMessage({ table: tableState({ seats, balances, pot: '2000000000', roundId: '1', turn: turnOf(alice, 1) }) }),
  );
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  await page.getByTestId('on-turn-card').getByRole('button', { name: 'Shoot', exact: true }).click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  const aliceRow = playerRow(page, 'Alice');
  // The card still shows the turn screen of Alice, so it shows the reaction and the row does not.
  await expect(page.getByTestId('card-result')).toHaveText('sending');
  await expect(aliceRow.getByTestId('row-card-Alice')).toHaveCount(0);

  // A Timeout of the maintainer moves the turn to Bob before the result of the Shoot.
  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({ seats, balances, pot: '2000000000', roundId: '2', turn: turnOf(bob, 2) }),
      events: [skippedTurn(10, alice)],
    }),
  );
  await clickScreensUntil(page, page.getByTestId('turn-player'));
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  await expect(page.getByTestId('card-result')).toHaveText('');
  await expect(aliceRow.getByTestId('row-card-result-Alice')).toHaveText('sending');
  // The Shoot of Alice is still pending, but the card shows another screen: Pass and Shoot of the
  // card of Bob are enabled with no spinner (demo.md *Reactions*, **Card actions and a new screen**).
  const bobShoot = page.getByTestId('on-turn-card').getByRole('button', { name: 'Shoot', exact: true });
  await expect(bobShoot).toBeEnabled();
  await expect(bobShoot.locator('[data-slot="spinner"]')).toHaveCount(0);
  await expect(page.getByTestId('on-turn-card').getByRole('button', { name: 'Pass', exact: true })).toBeEnabled();
  await page.getByTestId('on-turn-card').getByRole('button', { name: 'Pass', exact: true }).click();
  await expect.poll(() => backend.hashes.length).toBe(2);

  // The card shows the turn screen of Bob with his reaction, so his row shows none.
  await expect(page.getByTestId('card-result')).toHaveText('sending');
  await expect(playerRow(page, 'Bob').getByTestId('row-card-Bob')).toHaveCount(0);
  await expect(aliceRow.getByTestId('row-card-Alice')).toContainText('Shoot (card)');
  await expect(aliceRow.getByTestId('row-card-result-Alice')).toHaveText('sending');

  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({ seats, balances, pot: '2000000000', roundId: '2', turn: turnOf(bob, 2) }),
      refused: [{ sender: alice, exitCode: 1302, hash: backend.hashes[0] ?? '' }],
    }),
  );

  await expect(aliceRow.getByTestId('row-card-result-Alice')).toHaveText(/^1302 /);
  await expect(page.getByTestId('card-result')).toHaveText('sending');
});

test('demo#8 case 16 in testnet mode: a press of Pass while the Shoot of the same screen is pending sends nothing and gives C6', async ({ page }) => {
  const backend = await openTableA(page);
  const [alice = '', bob = ''] = backend.addresses();
  const seats = [
    { seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 },
    { seatKey: 2, player: bob, paid: true, pendingSkip: false, timeoutCount: 0 },
  ];
  const balances = [
    { player: alice, balance: '50000000000' },
    { player: bob, balance: '50000000000' },
  ];
  backend.sendState(
    TABLE_A,
    stateMessage({
      table: tableState({
        seats,
        balances,
        pot: '2000000000',
        roundId: '5',
        turn: { seatKey: 1, player: alice, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
      }),
    }),
  );
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  const card = page.getByTestId('on-turn-card');

  await card.getByRole('button', { name: 'Shoot', exact: true }).click();
  await expect.poll(() => backend.relayed.length).toBe(1);
  await card.getByRole('button', { name: 'Pass', exact: true }).click();

  await expectReaction(page, 'card-result', {
    code: 'C6 StaleScreen',
    why: 'This screen shows round 5. The chain is at round 5, or a Shoot or a Pass of round 5 waits for its result.',
    fix: 'Read the current screen, then act again.',
  });
  expect(backend.relayed).toHaveLength(1);
});

test('demo#8 an open with no lobby transaction: the open button waits 69 s, and at 70 s the result line shows R3 MessageExpired and the button is enabled', async ({
  page,
}) => {
  const backend = await installFakeBackend(page, { console: (addresses) => [consoleWithSeqno7(addresses)] });
  await openTestnetConsole(page);
  await expect(openButton(page)).toBeEnabled();
  // The paused clock signs the open at the start time. The message expires 60 s later.
  const messageExpiry = formatClock(START_MS / 1e3 + MESSAGE_EXPIRY_SECONDS);
  const hintExpiry = formatClock(START_MS / 1e3 + MESSAGE_EXPIRY_SECONDS + EXPIRY_GRACE_SECONDS);

  await openTable(page);
  await expect.poll(() => backend.relayed.length).toBe(1);
  await tick(page, MESSAGE_EXPIRY_SECONDS + EXPIRY_GRACE_SECONDS - 1);

  await expect(openButton(page)).toBeDisabled();
  await expectHint(
    page,
    openButton(page),
    `An open waits for the reply of the lobby. The reply enables the button. With no reply, the expiry of the open at ${hintExpiry} enables it.`,
  );
  await expect(page.getByTestId('open-result')).toHaveText('sending');
  await tick(page, 1);

  await expectReaction(page, 'open-result', {
    code: 'R3 MessageExpired',
    why: `The message of the open did not reach the chain before it expired at ${messageExpiry}. 10 s after that time, the console still had no event and no refusal of it.`,
    fix: 'Act again. When this repeats, check that the backend runs.',
  });
  await expect(openButton(page)).toBeEnabled();
});

const SHORT_TURN_HINT = '5 s is too short in testnet mode. A waiting screen on the on-turn card can leave the next player too little time to act.';
const TIME_HINT = 'A message reaches the chain some seconds after the press. A Shoot or a Pass close to the turn deadline can get 1302 TurnExpired.';

/** The holder of the hint around the control `control`. */
const holderOf = (control: Locator): Locator => control.locator('xpath=ancestor::*[@data-hint][1]');

test('demo#12 5 s turn time hint: in testnet mode the choice 5 s has the hint and the choice 15 s has none', async ({ page }) => {
  await installFakeBackend(page, { console: (addresses) => [consoleWithSeqno7(addresses)] });
  await openTestnetConsole(page);
  const choice = (seconds: number): Locator => page.getByTestId('open-form').getByRole('button', { name: `${seconds} s`, exact: true });

  await holderOf(choice(5)).hover();

  await expect(page.getByRole('tooltip')).toHaveText(SHORT_TURN_HINT);
  await expect(holderOf(choice(15))).toHaveAttribute('data-hint', '');
  // The hint does not disable the choice: a press selects 5 s.
  await choice(5).click();
  await expect(choice(5)).toHaveAttribute('aria-pressed', 'true');
});

test('demo#12 5 s turn time hint: in simulated mode the choice 5 s has no hint', async ({ page }) => {
  await openConsole(page);
  const holder = holderOf(page.getByTestId('open-form').getByRole('button', { name: '5 s', exact: true }));

  await holder.hover();

  await expect(holder).toHaveAttribute('data-hint', '');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});

test('demo#12 time readout hint: in testnet mode the time readout of the on-turn card has the hint', async ({ page }) => {
  const backend = await openTableA(page);
  const [alice = '', bob = ''] = backend.addresses();
  backend.sendState(
    TABLE_A,
    stateMessage({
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
        roundId: '5',
        turn: { seatKey: 1, player: alice, gate1: 2, gate2: 30, deadline: START_MS + 30_000 },
      }),
    }),
  );
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');

  await holderOf(page.getByTestId('readout-deadline')).hover();

  await expect(page.getByRole('tooltip')).toHaveText(TIME_HINT);
});

test('demo#12 time readout hint: in simulated mode the time readout of the on-turn card has no hint', async ({ page }) => {
  await openTestTable(page);
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: [2, 8] });
  const holder = holderOf(page.getByTestId('readout-deadline'));

  await holder.hover();

  await expect(page.getByTestId('readout-deadline')).toBeVisible();
  await expect(holder).toHaveAttribute('data-hint', '');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});
