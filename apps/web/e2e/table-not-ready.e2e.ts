import { expect, test } from './support/test';
import { messageLog, openConsole } from './support/console';
import { tableRows } from './support/lobby';
import { playerRow } from './support/table';
import { expectHint } from './support/reaction';

const NOT_READY_HINT = 'The table is not ready yet.';
const PLAYERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;
const ROW_ACTIONS = ['Join', 'Leave', 'Shoot', 'Pass'] as const;
const MOVE_BUTTONS = ['move-deposit', 'move-withdraw'] as const;

test('versioning#3 a table with version 0.0.0 shows "not ready" in the lobby list and on its page, and each player action is disabled with its hint', async ({
  page,
}) => {
  await openConsole(page, { testTableReady: false });
  const sent = (await messageLog(page)).length;
  const row = tableRows(page).filter({ hasText: 'Test table' });

  await expect(row).toContainText('not ready');
  await row.getByRole('button', { name: 'Open' }).click();

  await expect(page.getByTestId('table-state')).toHaveText('not ready');
  await expect(page.getByText(/VersionMismatch|out of date/i)).toHaveCount(0);
  const alice = playerRow(page, 'Alice');
  await expect(alice).toBeVisible();
  await Promise.all(
    ROW_ACTIONS.map(async (action) => {
      await expect(alice.getByRole('button', { name: action, exact: true })).toBeDisabled();
    }),
  );
  await Promise.all(
    MOVE_BUTTONS.map(async (trigger) => {
      await expect(page.getByTestId(`${trigger}-Alice`)).toBeDisabled();
    }),
  );
  await ROW_ACTIONS.reduce<Promise<void>>(async (previous, action) => {
    await previous;
    await expectHint(page, alice.getByRole('button', { name: action, exact: true }), NOT_READY_HINT);
  }, Promise.resolve());
  await MOVE_BUTTONS.reduce<Promise<void>>(async (previous, trigger) => {
    await previous;
    await expectHint(page, page.getByTestId(`${trigger}-Alice`), NOT_READY_HINT);
  }, Promise.resolve());
  await Promise.all(
    PLAYERS.map(async (name) => {
      await expect(playerRow(page, name).getByRole('button', { name: /^(Join|Leave|Shoot|Pass)$/ }).and(page.locator(':not([aria-disabled="true"])'))).toHaveCount(0);
    }),
  );
  expect((await messageLog(page)).length).toBe(sent);
});

test('versioning#3 a table that is ready shows no "not ready" and enables each row action', async ({ page }) => {
  await openConsole(page);
  const row = tableRows(page).filter({ hasText: 'Test table' });

  await expect(row).not.toContainText('not ready');
  await row.getByRole('button', { name: 'Open' }).click();

  await expect(page.getByTestId('next-step')).toBeVisible();
  await expect(page.getByTestId('table-state')).toHaveCount(0);
  await expect(playerRow(page, 'Alice').getByRole('button', { name: 'Join', exact: true })).toBeEnabled();
  await expect(page.getByTestId('move-deposit-Alice')).toBeEnabled();
  await expect(page.getByTestId('move-withdraw-Alice')).toBeEnabled();
});
