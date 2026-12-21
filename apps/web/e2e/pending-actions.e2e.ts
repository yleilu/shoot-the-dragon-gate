import type { Page } from '@playwright/test';
import type { ConsoleMessage, OpenResultMessage } from '@stdg/backend-api';
import { TABLE_A, TABLE_B, consoleMessage, stateMessage, tableState } from '../src/chain/testnet/fake-messages';
import { skippedTurn } from '../src/chain/testnet/fake-events';
import { formatClock } from '../src/game/format';
import { START_TIME, tick } from './support/console';
import { installFakeBackend, openTestnetConsole } from './support/fake-backend';
import type { FakeBackend } from './support/fake-backend';
import { openButton, openTable } from './support/lobby';
import { expectReaction, openMoveDgs } from './support/reaction';
import { PENDING_HINT, expectPending, expectSettled, recordStates, spinnerOf, waitForResult } from './support/pending';
import type { ControlState } from './support/pending';
import { cardButton } from './support/scenarios';
import { deposit, openTestTable, playerRow } from './support/table';
import { expect, test } from './support/test';

// demo.md *Reactions*, **Pending actions** and **Results of an accepted message in testnet mode**.

const START_MS = START_TIME.getTime();
const EXPIRY_SECONDS = 60;
const GRACE_SECONDS = 10;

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

/** Sends a state message of table A with one event of Alice, with the relay hash `hash`, and the table state `table`. */
const sendEventWithHash = (backend: FakeBackend, hash: string, table = tableState()): void => {
  const [alice = ''] = backend.addresses();
  backend.sendState(TABLE_A, stateMessage({ table, events: [{ ...skippedTurn(10 + backend.hashes.length, alice), hash }] }));
};

/** The table state of table A with Alice seated. */
const aliceSeated = (backend: FakeBackend): ReturnType<typeof tableState> => {
  const [alice = ''] = backend.addresses();

  return tableState({ seats: [{ seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 }] });
};

/** Each state while the reaction was "sending" shows the spinner, the disabled `button` and the hint `pending`. */
const expectPendingStates = (states: readonly ControlState[], button: string, hint: string | null): void => {
  const sending = states.filter(({ result }) => result === 'sending');
  expect(sending.length).toBeGreaterThan(0);
  sending.forEach((state) => {
    expect(state.buttons[button]).toEqual({ spinner: true, disabled: true });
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
  const joinStates = await recordStates(page, { area: '[data-testid$="-row-Alice"]', buttons: ['Join', 'Leave'], result: 'row-result-Alice' });

  await rowButton(page, 'Alice', 'Join').click();
  await waitForResult(joinStates);

  expectPendingStates(joinStates(), 'Join', PENDING_HINT);
  // The seat button of the seated player shows Leave after the result of the Join.
  expect(joinStates().at(-1)).toMatchObject({ result: 'ok', buttons: { Leave: { spinner: false, disabled: false } } });
  await expectSettled(rowButton(page, 'Alice', 'Leave'));

  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await expect(openButton(page)).toBeEnabled();
  const openStates = await recordStates(page, { area: '[data-testid="open-form"]', buttons: ['Open table'], result: 'open-result' });
  await openTable(page);
  await waitForResult(openStates);

  expectPendingStates(openStates(), 'Open table', null);
  expect(openStates().filter(({ result }) => result === 'sending').every(({ openLogSpinner }) => openLogSpinner)).toBe(true);
  expect(openStates().at(-1)).toMatchObject({ buttons: { 'Open table': { spinner: false, disabled: false } }, openLogSpinner: false });
});

test('demo#8 in testnet mode with a fake backend Join shows a spinner and is disabled until its result, and the open button and the open log show a spinner until the reply of the lobby', async ({
  page,
}) => {
  const backend = await openTestnetTableA(page);

  await rowButton(page, 'Alice', 'Join').click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  await expectPending(page, rowButton(page, 'Alice', 'Join'), PENDING_HINT);
  // The seat button keeps its width of 80 px with the spinner (demo.md *Page layout*, **Seat button**).
  expect((await page.getByTestId('seat-button-Alice').boundingBox())?.width).toBe(80);
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  // The keyboard reaches the pending button, its hint shows, and a press sends no second Join.
  await rowButton(page, 'Alice', 'Join').blur();
  await rowButton(page, 'Alice', 'Join').focus();
  await expect(page.getByRole('tooltip')).toHaveText(PENDING_HINT);
  await rowButton(page, 'Alice', 'Join').press('Enter');
  sendEventWithHash(backend, backend.hashes[0] ?? '');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
  expect(backend.hashes.length).toBe(1);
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

test('demo#8 in testnet mode a Join ends with ok when a state message holds an event with its relay hash, and a Leave with no event and no refusal shows the spinner at 69 s and ends with R3 MessageExpired 70 s after the signing', async ({
  page,
}) => {
  const backend = await openTestnetTableA(page);
  await rowButton(page, 'Alice', 'Join').click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  sendEventWithHash(backend, backend.hashes[0] ?? '', aliceSeated(backend));
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');

  await rowButton(page, 'Alice', 'Leave').click();
  await expect.poll(() => backend.hashes.length).toBe(2);
  // An event with the hash of the Join, not of the Leave, leaves the Leave pending.
  sendEventWithHash(backend, backend.hashes[0] ?? '', aliceSeated(backend));
  await tick(page, EXPIRY_SECONDS + GRACE_SECONDS - 1);
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  await expectPending(page, rowButton(page, 'Alice', 'Leave'), PENDING_HINT);
  await tick(page, 1);

  await expectReaction(page, 'row-result-Alice', {
    code: 'R3 MessageExpired',
    why: `The message of the Leave did not reach the chain before it expired at ${formatClock(START_MS / 1e3 + EXPIRY_SECONDS)}. 10 s after that time, the console still had no event and no refusal of it.`,
    fix: 'Act again. When this repeats, check that the backend runs.',
  });
  await expectSettled(rowButton(page, 'Alice', 'Leave'));
});

/** Changes the page through the hash, as a link does, and waits for the page. */
const gotoPage = async (page: Page, hash: string, shown: ReturnType<Page['getByTestId']>): Promise<void> => {
  await page.evaluate((next) => {
    window.location.hash = next;
  }, hash);
  await expect(shown).toBeVisible();
};

test('demo#8 a late result of a Deposit does not replace the reaction of a later Join of the same row', async ({ page }) => {
  const backend = await openTestnetTableA(page);
  const popover = await openMoveDgs(page, 'Alice', 'Deposit');
  await popover.getByRole('textbox').fill('5');
  await popover.getByTestId('move-dgs-submit').click();
  await expect.poll(() => backend.hashes.length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  // The Deposit stays pending, and the seat button is a different control with its own pending state.
  await rowButton(page, 'Alice', 'Join').click();
  await expect.poll(() => backend.hashes.length).toBe(2);

  sendEventWithHash(backend, backend.hashes[0] ?? '');
  await expect(page.getByTestId('move-deposit-Alice')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');

  sendEventWithHash(backend, backend.hashes[1] ?? '');
  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
});

test('demo#8 a row action that is pending at a page change shows its result after the return to the table page', async ({ page }) => {
  const backend = await openTestnetTableA(page);
  await rowButton(page, 'Alice', 'Join').click();
  await expect.poll(() => backend.hashes.length).toBe(1);

  await gotoPage(page, '#/', openButton(page));
  await gotoPage(page, `#/table/${TABLE_A}`, playerRow(page, 'Alice'));
  await expect(page.getByTestId('row-result-Alice')).toHaveText('sending');
  sendEventWithHash(backend, backend.hashes[0] ?? '');

  await expect(page.getByTestId('row-result-Alice')).toHaveText('ok');
});

test('demo#8 a Shoot of the on-turn card that is pending at a page change shows its result after the return to the table page', async ({ page }) => {
  const backend = await openTestnetTableA(page);
  const [alice = ''] = backend.addresses();
  const seat = { seatKey: 1, player: alice, paid: true, pendingSkip: false, timeoutCount: 0 };
  // The turn stays in the state message of the event, so that the card still shows its reaction.
  const onTurn = tableState({ seats: [seat], turn: { seatKey: 1, player: alice, gate1: 2, gate2: 30, deadline: START_MS + 30_000 } });
  backend.sendState(TABLE_A, stateMessage({ table: onTurn }));
  await expect(page.getByTestId('turn-player')).toHaveText('Alice');
  await cardButton(page, 'Shoot').click();
  await expect.poll(() => backend.hashes.length).toBe(1);

  await gotoPage(page, '#/', openButton(page));
  await gotoPage(page, `#/table/${TABLE_A}`, cardButton(page, 'Shoot'));
  await expect(page.getByTestId('card-result')).toHaveText('sending');
  sendEventWithHash(backend, backend.hashes[0] ?? '', onTurn);

  await expect(page.getByTestId('card-result')).toHaveText('ok');
});
