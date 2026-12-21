import type { Page } from '@playwright/test';
import { formatDgs, UNIT } from '../src/game/format';
import { START_TIME, messageLog } from './support/console';
import { tableState } from './support/flow';
import { openMoveDgs } from './support/reaction';
import { cardButton } from './support/scenarios';
import { openTestTable, playerRow, seatTwo, tableOfPage } from './support/table';
import { expect, test } from './support/test';

// demo.md *Blocks*: the block interval, the snapshot one block late and the effects on the page.

const BLOCK_MS = 400;
// A limit on the blocks of one action, so that a trace that never ends fails the test. Provisional, not measured.
const MAX_BLOCKS = 30;
const QUEUE = [2, 8, 1, 9];

const blockNumber = (page: Page): Promise<number> => page.evaluate(() => window.__stdgSim.blockNumber());

/** Moves the fake clock one block interval and waits until that block starts. Gives its number. */
const nextBlock = async (page: Page): Promise<number> => {
  const next = (await blockNumber(page)) + 1;
  await page.clock.runFor(BLOCK_MS);
  await expect.poll(() => blockNumber(page)).toBe(next);

  return next;
};

/** Runs blocks until `done` gives true. */
const blocksUntil = async (page: Page, done: () => Promise<boolean>): Promise<void> => {
  for (let blocks = 0; blocks < MAX_BLOCKS; blocks += 1) {
    if (await done()) {
      return;
    }
    await nextBlock(page);
  }
  throw new Error(`The page did not reach the state in ${MAX_BLOCKS} blocks`);
};

const textOf = async (page: Page, testId: string): Promise<string | null> => {
  const found = page.getByTestId(testId);

  return (await found.count()) === 0 ? null : found.first().textContent();
};

/** Deposits 50 DGS for `name` through the Move DGS popover and runs blocks until the result. */
const depositInBlocks = async (page: Page, name: string): Promise<void> => {
  const popover = await openMoveDgs(page, name, 'Deposit');
  await popover.getByRole('textbox').fill('50');
  await popover.getByTestId('move-dgs-submit').click();
  await blocksUntil(page, async () => ((await textOf(page, `row-result-${name}`)) ?? '').startsWith('ok'));
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
};

/** Bob and Alice deposit, the queue is set, then Bob and Alice join, each through the blocks. So Bob is on turn. */
const seatInBlocks = async (page: Page, table: string): Promise<void> => {
  await depositInBlocks(page, 'Bob');
  await depositInBlocks(page, 'Alice');
  await page.evaluate(([address, cards]) => {
    void window.__stdgSim.setNextCards(address, cards);
  }, [table, QUEUE] as const);
  await blocksUntil(page, async () => (await messageLog(page)).some(({ op }) => op === 'SetNextCards'));
  for (const name of ['Bob', 'Alice']) {
    await playerRow(page, name).getByRole('button', { name: 'Join', exact: true }).click();
    // The seated row can show during the trace. The result comes at the finality block.
    await blocksUntil(page, async () => (await textOf(page, `row-result-${name}`)) === 'ok');
  }
  await blocksUntil(page, async () => (await textOf(page, 'turn-player')) === 'Bob');
};

/** One state that the page showed, with the block that ran at that time. */
interface PageState {
  readonly block: number;
  readonly texts: Readonly<Record<string, string | null>>;
  /** True when the button holds a spinner, by its key. */
  readonly spinners: Readonly<Record<string, boolean>>;
  readonly entries: number;
}

/** A button to watch: the selector of its area and its label. */
interface WatchedButton {
  readonly area: string;
  readonly label: string;
}

let recorders = 0;

/**
 * Records each state of the page after each change, through a `MutationObserver`, with the number of
 * the block that ran at that time. A render can come after the start of the next block, so a state
 * can carry a later block than the block of its snapshot, never an earlier block.
 */
const recordPage = async (
  page: Page,
  testIds: readonly string[],
  buttons: Readonly<Record<string, WatchedButton>>,
): Promise<() => readonly PageState[]> => {
  const states: PageState[] = [];
  recorders += 1;
  const name = `recordBlockState${recorders}`;
  await page.exposeFunction(name, (state: PageState) => {
    states.push(state);
  });
  await page.evaluate(({ ids, watched, recorder }) => {
    const record = (window as unknown as Record<string, (state: unknown) => void>)[recorder];
    if (record === undefined) {
      throw new Error(`The page has no function ${recorder}`);
    }
    const read = (): void => {
      const texts = Object.fromEntries(ids.map((id) => [id, document.querySelector(`[data-testid="${id}"]`)?.textContent ?? null]));
      const spinners = Object.fromEntries(
        Object.entries(watched).map(([key, { area, label }]) => {
          const button = [...document.querySelectorAll(`${area} button`)].find((candidate) => candidate.textContent?.trim() === label);

          return [key, button?.querySelector('[data-slot="spinner"]') !== null && button !== undefined];
        }),
      );
      record({
        block: window.__stdgSim.blockNumber(),
        texts,
        spinners,
        entries: document.querySelectorAll('[data-testid="history-entry"]').length,
      });
    };
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    read();
  }, { ids: [...testIds], watched: buttons, recorder: name });

  return () => [...states];
};

/** Runs blocks until the message log holds a message `op` after `start`. Gives that message. */
const blocksUntilLogged = async (page: Page, op: string, start: number) => {
  await blocksUntil(page, async () => (await messageLog(page)).slice(start).some((message) => message.op === op));
  const found = (await messageLog(page)).slice(start).find((message) => message.op === op);
  if (found === undefined) {
    throw new Error(`The message log has no ${op}`);
  }

  return found;
};

/** The pending state of the Pass of Bob: on the card while it shows Bob's turn, else in the row of Bob. */
const passPending = ({ texts, spinners }: PageState): boolean =>
  texts['turn-player'] === 'Bob'
    ? texts['card-result'] === 'sending' && spinners['pass'] === true
    : texts['row-card-result-Bob'] === 'sending';

const passResult = ({ texts }: PageState): string | null =>
  texts['turn-player'] === 'Bob' ? (texts['card-result'] ?? null) : (texts['row-card-result-Bob'] ?? null);

test('blockMs=-1 stops the start', async ({ page }) => {
  await page.goto('/?blockMs=-1');

  await expect(page.getByText(/^⚠ The simulated chain did not start\. BlockIntervalInvalid: .+\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('blockMs=0 starts the console', async ({ page }) => {
  await page.goto('/?blockMs=0');

  await expect(page.getByTestId('status-bar')).toBeVisible();
});

test('demo#2 pending until the finality block', async ({ page }) => {
  const table = await openTestTable(page, { blockMs: BLOCK_MS });
  await seatInBlocks(page, table);
  const before = await page.getByTestId('history-entry').count();
  const start = (await messageLog(page)).length;
  const states = await recordPage(page, ['turn-player', 'card-result', 'row-card-result-Bob'], {
    pass: { area: '[data-testid="on-turn-card"]', label: 'Pass' },
  });

  await cardButton(page, 'Pass').click();
  const pass = await blocksUntilLogged(page, 'Pass', start);
  await nextBlock(page);

  const finality = pass.lastBlock + 1;
  await expect(page.getByTestId('history-entry')).toHaveCount(before + 1);
  await expect.poll(() => passResult(states().at(-1) ?? { block: 0, texts: {}, spinners: {}, entries: 0 })).toBe('ok');
  const pressed = states().filter((state) => state.block > pass.block - 1);
  const shown = pressed.filter((state) => passPending(state) || passResult(state) === 'ok');
  expect(shown.filter((state) => state.block <= pass.lastBlock).every(passPending)).toBe(true);
  // The recorder records only changes: the last state before the finality block still shows the pending state.
  const lastBefore = pressed.filter((state) => state.block < finality).at(-1);
  expect(lastBefore !== undefined && passPending(lastBefore)).toBe(true);
  expect(pressed.filter((state) => state.entries > before).every((state) => state.block >= finality)).toBe(true);
  expect(pressed.filter((state) => passResult(state) === 'ok').every((state) => state.block >= finality)).toBe(true);
  expect(pressed.some((state) => state.block === finality && state.entries === before + 1 && passResult(state) === 'ok')).toBe(true);
});

test('demo#2 Move DGS confirms at the finality block', async ({ page }) => {
  const table = await openTestTable(page, { blockMs: BLOCK_MS });
  await seatInBlocks(page, table);
  const balance = BigInt((await tableState(page, table)).balances['Bob'] ?? '0');
  const start = (await messageLog(page)).length;
  const popover = await openMoveDgs(page, 'Bob', 'Deposit');
  await popover.getByRole('textbox').fill('10');
  const submit = popover.getByTestId('move-dgs-submit');
  await expect(submit).toHaveText('Deposit 10 DGS');
  const states = await recordPage(page, ['popover-result', 'table-balance-Bob'], {
    submit: { area: '[role="dialog"]', label: 'Confirming…' },
  });

  await submit.click();
  const transfer = await blocksUntilLogged(page, 'AskToTransfer', start);
  await nextBlock(page);

  const finality = transfer.lastBlock + 1;
  const after = formatDgs(balance + 10n * UNIT);
  await expect(popover.getByTestId('popover-result')).toHaveText(`ok · Table ${formatDgs(balance)} → ${after} DGS`);
  await expect(page.getByTestId('table-balance-Bob')).toHaveText(after);
  const pressed = states().filter((state) => state.block >= transfer.block - 1 && state.texts['popover-result'] !== '');
  const pending = pressed.filter((state) => state.texts['popover-result'] === 'sending');
  expect(pending.length).toBeGreaterThan(0);
  expect(pending.every((state) => state.spinners['submit'] === true && state.block <= finality)).toBe(true);
  expect(pressed.filter((state) => state.block < finality).at(-1)?.texts['popover-result']).toBe('sending');
  expect(pressed.filter((state) => state.texts['popover-result']?.startsWith('ok') === true).every((state) => state.block >= finality)).toBe(true);
});

test('demo#2 the Timeout waits for its finality block', async ({ page }) => {
  const table = await openTestTable(page, { blockMs: BLOCK_MS });
  await seatInBlocks(page, table);
  const { roundId, turn } = await tableState(page, table);
  if (turn === null) {
    throw new Error('No turn after the joins');
  }
  const deadlineMs = turn.deadline * 1e3;
  const now = await page.evaluate(() => Date.now());
  const blocksBefore = Math.ceil((deadlineMs - now) / BLOCK_MS) - 1;
  const first = await blockNumber(page);
  await page.clock.runFor(blocksBefore * BLOCK_MS);
  await expect.poll(() => blockNumber(page)).toBe(first + blocksBefore);
  const start = (await messageLog(page)).length;
  const states = await recordPage(page, ['timeout-overlay'], {});

  // The first block at or after the turn deadline reads the expired turn, and the maintainer sends the Timeout.
  const expiredBlock = await nextBlock(page);
  expect(await page.evaluate(() => Date.now())).toBeGreaterThanOrEqual(deadlineMs);
  const timeout = await blocksUntilLogged(page, 'Timeout', start);
  await nextBlock(page);
  await nextBlock(page);

  const finality = timeout.lastBlock + 1;
  await expect(page.getByTestId('timeout-overlay')).toContainText('Bob has timed out');
  expect((await messageLog(page)).filter((message) => message.op === 'Timeout' && message.roundId === BigInt(roundId))).toHaveLength(1);
  expect(timeout.block).toBe(expiredBlock + 1);
  const overlay = (state: PageState): string => state.texts['timeout-overlay'] ?? '';
  const waiting = states().filter((state) => overlay(state).includes('The console waits for the Timeout of the maintainer.'));
  expect(waiting.length).toBeGreaterThan(0);
  expect(waiting.every((state) => state.block > expiredBlock && state.block <= finality)).toBe(true);
  expect(overlay(states().filter((state) => state.block < finality).at(-1) ?? { block: 0, texts: {}, spinners: {}, entries: 0 })).toContain(
    'The console waits for the Timeout of the maintainer.',
  );
  const timedOut = states().filter((state) => overlay(state).includes('Bob has timed out'));
  expect(timedOut.every((state) => state.block >= finality)).toBe(true);
  expect(timedOut.some((state) => state.block === finality)).toBe(true);
});

test('demo#2 blockMs=0 keeps the result at once', async ({ page }) => {
  await openTestTable(page, { blockMs: 0 });
  await seatTwo(page, { first: 'Bob', second: 'Alice', queue: QUEUE });
  await expect(page.getByTestId('turn-player')).toHaveText('Bob');
  const before = await page.getByTestId('history-entry').count();

  await cardButton(page, 'Pass').click();

  await expect(page.getByTestId('row-card-result-Bob')).toHaveText('ok');
  await expect(page.getByTestId('history-entry')).toHaveCount(before + 1);
  expect(await blockNumber(page)).toBe(0);
});

test('demo#2 no blockMs gives 400 ms', async ({ page }) => {
  await page.clock.install({ time: new Date(START_TIME.getTime() - 1e3) });
  await page.clock.pauseAt(START_TIME);
  await page.goto('/');
  await page.locator('[data-testid^="table-row-"]').filter({ hasText: 'Test table' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('next-step')).toBeVisible();
  const table = await tableOfPage(page);
  await seatInBlocks(page, table);
  const start = (await messageLog(page)).length;
  const first = await blockNumber(page);

  await cardButton(page, 'Pass').click();
  await page.clock.runFor(2 * BLOCK_MS);

  await expect.poll(() => blockNumber(page)).toBe(first + 2);
  expect((await messageLog(page)).slice(start)).toEqual([]);
  const sending = async (): Promise<boolean> =>
    (await textOf(page, 'turn-player')) === 'Bob'
      ? (await textOf(page, 'card-result')) === 'sending'
      : (await textOf(page, 'row-card-result-Bob')) === 'sending';
  await expect.poll(sending).toBe(true);
});
