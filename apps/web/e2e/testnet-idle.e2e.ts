import type { Locator, Page } from '@playwright/test';
import { TABLE_A, TABLE_B, consoleMessage, stateMessage } from '../src/chain/testnet/fake-messages';
import { tick } from './support/console';
import { installFakeBackend, openTestnetConsole } from './support/fake-backend';
import type { ActivityState, FakeBackend } from './support/fake-backend';
import { expect, test } from './support/test';

const CHANNELS = ['console', TABLE_A, TABLE_B] as const;
/** The wait of a channel from its close to its next open (`REOPEN_MS` of `channel.ts`), in seconds. */
const REOPEN_SECONDS = 10;

const statusBar = (page: Page): Locator => page.getByTestId('status-bar');

const staleMark = (value: Locator): Locator => value.locator('xpath=(ancestor-or-self::*|descendant::*)[@data-stale="true"]');

const expectStale = async (value: Locator, stale: boolean): Promise<void> => {
  if (stale) {
    await expect(staleMark(value).first()).toBeAttached();
  } else {
    await expect(staleMark(value)).toHaveCount(0);
  }
};

/** A value of the table channel and a value of the console channel on the table page. */
const channelValues = (page: Page): Locator[] => [statusBar(page).getByTestId('timeout-state'), statusBar(page).getByTestId('maintainer-ton')];

/** Sets the visibility of the page and sends `visibilitychange`, as a browser does at a change of tab. */
const setVisibility = async (page: Page, visibility: DocumentVisibilityState): Promise<void> => {
  await page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visibility);
};

/** Waits until each channel has exactly `reports`. */
const expectReports = async (backend: FakeBackend, reports: readonly ActivityState[]): Promise<void> => {
  for (const channel of CHANNELS) {
    await expect.poll(() => backend.activity(channel), { message: `the reports of ${channel}` }).toEqual(reports);
  }
};

/** Opens the testnet console on the table page of TABLE_A, and waits for the first report of each channel. */
const openTablePage = async (page: Page): Promise<FakeBackend> => {
  const backend = await installFakeBackend(page, {
    console: () => [consoleMessage({ tables: [TABLE_A, TABLE_B] })],
    tables: { [TABLE_A]: { states: [stateMessage()] }, [TABLE_B]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);
  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table live');
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend live');
  await expectReports(backend, ['active']);

  return backend;
};

test('demo#12 architecture#13 a hidden tab sends one idle report on each channel, and the status bar shows both channels paused with muted values', async ({
  page,
}) => {
  const backend = await openTablePage(page);
  for (const value of channelValues(page)) {
    await expectStale(value, false);
  }

  await setVisibility(page, 'hidden');

  await expectReports(backend, ['active', 'idle']);
  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table paused (tab idle) · last update 12:00:00');
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend paused (tab idle) · last update 12:00:00');
  for (const value of channelValues(page)) {
    await expectStale(value, true);
  }
});

test('demo#12 architecture#13 a tab that shows again and gets a pointer move sends one active report on each channel, and each paused item stays until the next message of its channel', async ({
  page,
}) => {
  const backend = await openTablePage(page);
  await setVisibility(page, 'hidden');
  await expectReports(backend, ['active', 'idle']);

  await setVisibility(page, 'visible');
  await page.mouse.move(20, 20);

  await expectReports(backend, ['active', 'idle', 'active']);
  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table paused (tab idle) · last update 12:00:00');
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend paused (tab idle) · last update 12:00:00');
  for (const value of channelValues(page)) {
    await expectStale(value, true);
  }

  backend.sendState(TABLE_A, stateMessage());
  backend.sendConsole(consoleMessage({ tables: [TABLE_A, TABLE_B] }));

  await expect(statusBar(page).getByTestId('table-channel')).toHaveText('table live');
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend live');
  for (const value of channelValues(page)) {
    await expectStale(value, false);
  }
});

test('architecture#13 5 minutes of page time with no input send one idle report on each channel', async ({ page }) => {
  const backend = await openTablePage(page);

  await page.clock.fastForward('05:00');

  await expectReports(backend, ['active', 'idle']);
});

test('architecture#13 a key press on an idle page sends one active report on each channel', async ({ page }) => {
  const backend = await openTablePage(page);
  await page.clock.fastForward('05:00');
  await expectReports(backend, ['active', 'idle']);

  await page.keyboard.press('Shift');

  await expectReports(backend, ['active', 'idle', 'active']);
});

test('architecture#13 after each reopen, each channel gets one report of the current state, and on the console channel it follows the hello', async ({
  page,
}) => {
  const backend = await openTablePage(page);
  expect(backend.consoleKinds()).toEqual(['wallets', 'activity']);
  const closeAll = async (): Promise<void> => {
    await backend.closeConsole(1006);
    await backend.closeTable(TABLE_A, 1006);
    await backend.closeTable(TABLE_B, 1006);
    await expect(statusBar(page).getByTestId('table-channel')).toContainText('table offline');
    await expect(statusBar(page).getByTestId('console-channel')).toContainText('backend offline');
  };

  await closeAll();
  await tick(page, REOPEN_SECONDS);

  await expectReports(backend, ['active', 'active']);
  await expect.poll(() => backend.consoleKinds()).toEqual(['wallets', 'activity', 'wallets', 'activity']);

  // A change while the channels are closed sends nothing. The next open sends the current state.
  await closeAll();
  await setVisibility(page, 'hidden');
  await tick(page, REOPEN_SECONDS);

  await expectReports(backend, ['active', 'active', 'idle']);
  await expect.poll(() => backend.consoleKinds()).toEqual(['wallets', 'activity', 'wallets', 'activity', 'wallets', 'activity']);
});

test('demo#6 demo#12 a paused console channel shows no lost contact after 60 s, and after the change to active lost contact shows at 10 s and not at 9 s', async ({
  page,
}) => {
  await openTablePage(page);
  const maintainerState = statusBar(page).getByTestId('maintainer-state');
  const earlier = await maintainerState.innerText();
  expect(earlier).not.toBe('lost contact');
  await setVisibility(page, 'hidden');
  await expect(statusBar(page).getByTestId('console-channel')).toHaveText('backend paused (tab idle) · last update 12:00:00');

  await tick(page, 60);
  await expect(maintainerState).toHaveText(earlier);

  await setVisibility(page, 'visible');
  await page.mouse.move(20, 20);
  await tick(page, 9);
  await expect(maintainerState).toHaveText(earlier);

  await tick(page, 1);
  await expect(maintainerState).toHaveText('lost contact');
});
