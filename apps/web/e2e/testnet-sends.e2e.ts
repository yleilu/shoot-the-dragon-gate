import type { Page } from '@playwright/test';
import type { ConsoleMessage } from '@stdg/backend-api';
import { TABLE_A, consoleMessage, stateMessage } from '../src/chain/testnet/fake-messages';
import { installFakeBackend, openTestnetConsole, seqnoOf } from './support/fake-backend';
import type { FakeBackend, FakeBackendScript } from './support/fake-backend';
import { openButton } from './support/lobby';
import { expectHint, expectReaction, submitAmount } from './support/reaction';
import { playerRow } from './support/table';
import { expect, test } from './support/test';

const KEYS_ITEM = 'stdg.testKeys';
const WARNING = 'These keys are test keys. They must never hold real money.';

/** A console message with table A, and a wallet entry with 10 TON for each hello address. Alice has the seqno 7. */
const consoleWithSeqno7 = (addresses: readonly string[]): ConsoleMessage =>
  consoleMessage({
    tables: [TABLE_A],
    wallets: addresses.map((address, index) => ({ address, seqno: index === 0 ? 7 : 0, ton: '10000000000', dgs: '0' })),
  });

const openTableA = async (page: Page, relay?: FakeBackendScript['relay']): Promise<FakeBackend> => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWithSeqno7(addresses)],
    tables: { [TABLE_A]: { states: [stateMessage()] } },
    relay,
  });
  await openTestnetConsole(page);
  await page.evaluate((table) => {
    window.location.hash = `#/table/${table}`;
  }, TABLE_A);
  await expect(playerRow(page, 'Alice')).toBeVisible();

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
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('keysAtUnload'))).toBe('null');

  await expect(page.getByText(WARNING)).toBeVisible();
  await expect.poll(async () => (await walletAddresses(page)).length).toBe(5);
  const second = await walletAddresses(page);
  expect(second.filter((address) => first.includes(address))).toEqual([]);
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
  await page.getByRole('button', { name: 'Clear keys' }).click();

  await expect.poll(async () => (await walletAddresses(page)).length).toBe(5);
  await expect(page.getByTestId('test-keys-unreadable')).toHaveCount(0);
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

// WIP not final: docs/specs/demo.md Error texts, tracked in M4 — the spec has no row for a refusal of the relay or for a backend that the console cannot reach
test('demo#8 a Join that the relay refuses shows R1 RelayRefused with the reason of the relay', async ({ page }) => {
  await openTableA(page, { refuse: 'a message goes to an address that is not a contract of this game' });

  await pressRow(page, 'Alice', 'Join');

  await expectReaction(page, 'row-result-Alice', {
    code: 'R1 RelayRefused',
    why: 'The relay of the backend refused the message: a message goes to an address that is not a contract of this game.',
    fix: 'Report it as a defect, with the reason.',
  });
});

test('demo#8 a Join whose relay request fails shows R2 BackendUnreachable', async ({ page }) => {
  await openTableA(page, 'unreachable');

  await pressRow(page, 'Alice', 'Join');

  await expectReaction(page, 'row-result-Alice', {
    code: 'R2 BackendUnreachable',
    why: 'The console could not reach the relay of the backend.',
    fix: 'Check that the backend runs and that this browser has a network connection. Then act again.',
  });
});

test('demo#8 a Deposit in a build with no jetton master address shows R3 BuildValueMissing and sends nothing', async ({ page }) => {
  const backend = await openTableA(page);

  const popover = await submitAmount(page, 'Alice', 'Deposit', '5');

  await expectReaction(popover, 'popover-result', {
    code: 'R3 BuildValueMissing',
    why: 'The console build has no value for VITE_STDG_JETTON_MASTER_ADDRESS.',
    fix: 'Set VITE_STDG_JETTON_MASTER_ADDRESS in the environment of the build. Then build the console again.',
  });
  expect(backend.relayed).toEqual([]);
});
// WIP end: docs/specs/demo.md Error texts

// WIP not final: docs/specs/demo.md Disabled controls, tracked in M4 — the spec has no disabled state before the first console message
test('demo#8 before the first console message the open button is disabled with the connecting hint, and the console message enables it', async ({ page }) => {
  let sendConsole = false;
  await installFakeBackend(page, { console: (addresses) => (sendConsole ? [consoleWithSeqno7(addresses)] : []) });
  await openTestnetConsole(page);

  await expectHint(page, openButton(page), 'Connecting to the backend. The first console message enables this control.');
  sendConsole = true;
  await page.reload();

  await expect(openButton(page)).toBeEnabled();
});
// WIP end: docs/specs/demo.md Disabled controls
