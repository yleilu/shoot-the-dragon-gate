import type { Page } from '@playwright/test';
import type { ConsoleMessage, OpenResultMessage } from '@stdg/backend-api';
import { TABLE_A, TABLE_B, consoleMessage, stateMessage } from '../src/chain/testnet/fake-messages';
import { skippedTurn } from '../src/chain/testnet/fake-events';
import { formatClock } from '../src/game/format';
import { START_TIME, tick } from './support/console';
import { installFakeBackend, openTestnetConsole } from './support/fake-backend';
import type { FakeBackend } from './support/fake-backend';
import { openButton, openTable } from './support/lobby';
import { expectReaction } from './support/reaction';
import { PENDING_HINT, expectPending, expectSettled, recordStates, spinnerOf, waitForResult } from './support/pending';
import type { ControlState } from './support/pending';
import { deposit, openTestTable, playerRow } from './support/table';
import { expect, test } from './support/test';

// demo.md *Reactions*, **Pending actions** and **Results of an accepted message in testnet mode**.

const START_MS = START_TIME.getTime();
const EXPIRY_SECONDS = 60;

const rowButton = (page: Page, player: string, action: string) => playerRow(page, player).getByRole('button', { name: action, exact: true });

/** A console message with tables A and B, and 10 TON and seqno 0 for each hello address. */
const consoleWith = (addresses: readonly string[], openResults: readonly OpenResultMessage[] = []): ConsoleMessage =>
  consoleMessage({
    tables: [TABLE_A, TABLE_B],
    openResults,
    wallets: addresses.map((address) => ({ address, seqno: 0, ton: '10000000000', dgs: '0' })),
  });

/** Opens the console in testnet mode with a fake backend and the page of table A. */
const openTestnetTableA = async (page: Page): Promise<FakeBackend> => {
  const backend = await installFakeBackend(page, {
    console: (addresses) => [consoleWith(addresses)],
    tables: { [TABLE_A]: { states: [stateMessage()] }, [TABLE_B]: { states: [stateMessage()] } },
  });
  await openTestnetConsole(page);
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);
  await expect(playerRow(page, 'Alice')).toBeVisible();

  return backend;
};

/** Sends a state message of table A with one event of Alice, with the relay hash `hash`. */
const sendEventWithHash = (backend: FakeBackend, hash: string): void => {
  const [alice = ''] = backend.addresses();
  backend.sendState(TABLE_A, stateMessage({ events: [{ ...skippedTurn(10 + backend.hashes.length, alice), hash }] }));
};

/** Each state while the reaction was "sending" shows the spinner, the disabled control and the hint `pending`. */
const expectPendingStates = (states: readonly ControlState[], hint: string | null): void => {
  const sending = states.filter(({ result }) => result === 'sending');
  expect(sending.length).toBeGreaterThan(0);
  sending.forEach((state) => {
    expect(state).toMatchObject({ spinner: true, disabled: true });
  });
  if (hint !== null) {
    expect(sending.some(({ tooltip }) => tooltip === hint)).toBe(true);
  }
};

test('demo#8 in simulated mode Join shows a spinner and is disabled with its hint until its result, and the open button shows a spinner until the reply of the lobby, with a spinner row in the open log', async ({
  page,
}) => {
  await openTestTable(page);
  await deposit(page, 'Alice', '5');
  const joinStates = await recordStates(page, { area: '[data-testid$="-row-Alice"]', button: 'Join', result: 'row-result-Alice' });

  await rowButton(page, 'Alice', 'Join').click();
  await waitForResult(joinStates);

  expectPendingStates(joinStates(), PENDING_HINT);
  expect(joinStates().at(-1)).toMatchObject({ result: 'ok', spinner: false, disabled: false });
  await expectSettled(rowButton(page, 'Alice', 'Join'));

  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await expect(openButton(page)).toBeEnabled();
  const openStates = await recordStates(page, { area: '[data-testid="open-form"]', button: 'Open table', result: 'open-result' });
  await openTable(page);
  await waitForResult(openStates);

  expectPendingStates(openStates(), null);
  expect(openStates().filter(({ result }) => result === 'sending').every(({ openLogSpinner }) => openLogSpinner)).toBe(true);
  expect(openStates().at(-1)).toMatchObject({ spinner: false, disabled: false, openLogSpinner: false });
});

test('demo#8 in testnet mode with a fake backend Join shows a spinner and is disabled until its result, and the open button and the open log show a spinner until the reply of the lobby', async ({
  page,
}) => {
  const backend = await openTestnetTableA(page);

  await rowButton(page, 'Alice', 'Join').click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  await expectPending(page, rowButton(page, 'Alice', 'Join'), PENDING_HINT);
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  sendEventWithHash(backend, backend.hashes[0] ?? '');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
  await expectSettled(rowButton(page, 'Alice', 'Join'));

  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await openTable(page);
  await expect.poll(() => backend.hashes.length).toBe(2);
  await expect(spinnerOf(openButton(page))).toBeVisible();
  await expect(openButton(page)).toBeDisabled();
  await expect(spinnerOf(page.getByTestId('open-log'))).toBeVisible();
  // The paused clock gives the open the query id of the start time in ms. Each console message holds
  // the open results, so the fake backend sends one at each poll until the console shows the result.
  const opened = consoleWith(backend.addresses(), [{ kind: 'opened', queryId: String(START_MS), table: TABLE_B }]);
  await expect
    .poll(async () => {
      backend.sendConsole(opened);

      return page.getByTestId('open-result').textContent();
    })
    .not.toBe('sending');

  await expectSettled(openButton(page));
  await expect(spinnerOf(page.getByTestId('open-log'))).toHaveCount(0);
});

test('demo#8 in testnet mode a Join ends with ok when a state message holds an event with its relay hash, and a Leave with no event and no refusal ends with R3 MessageExpired 60 s after the signing and enables the button', async ({
  page,
}) => {
  const backend = await openTestnetTableA(page);
  await rowButton(page, 'Alice', 'Join').click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  sendEventWithHash(backend, backend.hashes[0] ?? '');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');

  await rowButton(page, 'Alice', 'Leave').click();
  await expect.poll(() => backend.hashes.length).toBe(2);
  // An event with the hash of the Join, not of the Leave, leaves the Leave pending.
  sendEventWithHash(backend, backend.hashes[0] ?? '');
  await tick(page, EXPIRY_SECONDS - 1);
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  await expect(rowButton(page, 'Alice', 'Leave')).toBeDisabled();
  await tick(page, 1);

  await expectReaction(page, 'row-result-Alice', {
    code: 'R3 MessageExpired',
    why: `The message of the Leave did not reach the chain before it expired at ${formatClock(START_MS / 1e3 + EXPIRY_SECONDS)}. The console got no event and no refusal of it.`,
    fix: 'Act again. When this repeats, check that the backend runs.',
  });
  await expectSettled(rowButton(page, 'Alice', 'Leave'));
});
