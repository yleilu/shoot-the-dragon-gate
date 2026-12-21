import { readFileSync } from 'node:fs';
import { Address } from '@ton/core';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { TestKeyExport } from '../../../packages/sandbox-toncenter/src/keys';
import { backendUrl, consoleUrl, FULLSTACK_PORTS } from '../../../packages/sandbox-toncenter/src/local-stack';
import { tableRows, openTablePage } from '../e2e/support/lobby';
import { CENTS, tableBalance } from '../e2e/support/money';
import { cardButton, onTurnCard } from '../e2e/support/scenarios';
import { deposit, playerRow, rowAction } from '../e2e/support/table';

// The full-stack test (`playwright.fullstack.config.ts`): the console in testnet mode, the backend in
// workerd and the compiled contracts on one sandbox chain behind the toncenter adapter. Each wait is a
// wait for a page state.

const KEYS_ITEM = 'stdg.testKeys';
// The fixed keys of the sandbox toncenter adapter. The Playwright loader reads no JSON import.
const testKeys: TestKeyExport = JSON.parse(readFileSync(new URL('../../../packages/sandbox-toncenter/test-keys.json', import.meta.url), 'utf8'));
const PLAYERS = ['Alice', 'Bob'] as const;
const BENCH_PLAYER = 'Carol';
const DEPOSIT = '50';
const ROUNDS = 2;

// The servers of the test. Each other request of the page fails the test.
const LOCAL_ORIGINS = new Set([consoleUrl(FULLSTACK_PORTS), backendUrl(FULLSTACK_PORTS)]);

const test = base.extend<{ networkGuard: readonly string[] }>({
  networkGuard: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      await context.route('**/*', async (route) => {
        const url = route.request().url();
        if (LOCAL_ORIGINS.has(new URL(url).origin)) {
          await route.continue();

          return;
        }
        blocked.push(url);
        await route.abort();
      });
      await use(blocked);

      expect(blocked, 'requests outside the local servers').toEqual([]);
    },
    { auto: true },
  ],
});

declare global {
  interface Window {
    /** Each text of the last-Timeout value of the status bar, in the order that the page showed them. */
    __lastTimeoutTexts: string[];
  }
}

// Writes the keys of test-keys.json to localStorage before the console loads, and records each text of
// the last-Timeout value: a "sent" value can show for less time than one poll of an assertion.
const prepare = async (page: Page): Promise<void> => {
  await page.addInitScript(
    ({ item, secretKeys }) => {
      localStorage.setItem(item, JSON.stringify(secretKeys));
      window.__lastTimeoutTexts = [];
      const record = (): void => {
        const value = document.querySelector('[data-testid="last-timeout"]');
        const text = value === null ? null : (value.textContent ?? '');
        if (text !== null && window.__lastTimeoutTexts.at(-1) !== text) {
          window.__lastTimeoutTexts.push(text);
        }
      };
      new MutationObserver(record).observe(document, { subtree: true, childList: true, characterData: true });
    },
    { item: KEYS_ITEM, secretKeys: testKeys.wallets.map(({ secretKey }) => secretKey) },
  );
};

/** The raw addresses of the 5 wallet rows of the lobby page. */
const walletAddresses = async (page: Page): Promise<readonly string[]> =>
  (await page.locator('[data-testid^="wallet-row-"] [title]').evaluateAll((spans) => spans.map((span) => span.getAttribute('title') ?? ''))).map(
    (address) => Address.parse(address).toRawString(),
  );

const lastTimeoutValue = (page: Page): Locator => page.getByTestId('last-timeout');

/** The round id of the round area heading, "Round #<id>". */
const roundIdOf = async (page: Page): Promise<number> => {
  const heading = await page.getByRole('heading', { name: /^Round #\d+$/ }).textContent();

  return Number((heading ?? '').replace('Round #', ''));
};

// Clicks each waiting screen of the on-turn card (an adjacent-gates card, a Timeout overlay) until the
// turn shows its Shoot button.
const reachShoot = async (page: Page): Promise<void> => {
  const shoot = cardButton(page, 'Shoot');
  const screen = onTurnCard(page).getByRole('button', { name: /next round$/ });
  await expect(shoot.or(screen).first()).toBeVisible();
  if (await shoot.isVisible()) {
    return;
  }
  await screen.first().click();
  await reachShoot(page);
};

// The round ids that a Timeout of the backend ends: each round id in a recorded last-Timeout text.
const timeoutRounds = async (page: Page): Promise<ReadonlySet<number>> =>
  new Set((await page.evaluate(() => window.__lastTimeoutTexts)).map((text) => Number(text.replace(/^.* · round /, ''))));

// The player on turn shoots with the start bet, and the round id moves on. With 5 s turns on the wall
// clock, a Timeout of the backend can end the round before the Shoot. Gives the round id and whether
// the Shoot ended the round: no last-Timeout text names that round.
const playRound = async (page: Page): Promise<{ readonly round: number; readonly shot: boolean }> => {
  await reachShoot(page);
  const round = await roundIdOf(page);
  await cardButton(page, 'Shoot').click();
  await expect.poll(() => roundIdOf(page)).toBeGreaterThan(round);

  return { round, shot: !(await timeoutRounds(page)).has(round) };
};

// Plays rounds until `rounds` rounds end with a Shoot, with at most `tries` rounds. Gives the round
// ids that ended before a Timeout of the backend, as the page showed them at that time.
const playRounds = async (page: Page, rounds: number, tries: number): Promise<readonly number[]> => {
  if (rounds === 0 || tries === 0) {
    return [];
  }
  const { round, shot } = await playRound(page);

  return shot ? [round, ...(await playRounds(page, rounds - 1, tries - 1))] : playRounds(page, rounds, tries - 1);
};

// Opens the console with the keys of test-keys.json, opens a table with the turn time `turnTime` and
// its page, and seats Alice and Bob with a deposit each. The console build has no contract address:
// the console messages of the backend give the addresses of GameLobby and of the jetton master.
const seatTwoPlayers = async (page: Page, turnTime: '5 s' | '15 s'): Promise<void> => {
  await prepare(page);
  await page.goto('/');
  await expect(page.getByTestId('status-bar')).toBeVisible();
  await expect.poll(() => walletAddresses(page)).toEqual(testKeys.wallets.map(({ address }) => Address.parse(address).toRawString()));

  // The table list shows the new table after its TableOpened.
  const form = page.getByTestId('open-form');
  await expect(form.getByRole('button', { name: 'Open table' })).toBeEnabled();
  const before = await tableRows(page).count();
  await form.getByRole('button', { name: turnTime, exact: true }).click();
  await form.getByRole('button', { name: 'Open table' }).click();
  await expect(tableRows(page)).toHaveCount(before + 1);
  const label = `Table #${before}`;
  await expect(tableRows(page).filter({ hasText: label })).toContainText(turnTime);
  await openTablePage(page, label);

  await PLAYERS.reduce(async (previous, name) => {
    await previous;
    await deposit(page, name, DEPOSIT);
    await expect.poll(() => tableBalance(page, name)).toBe(Number(DEPOSIT) * CENTS);
  }, Promise.resolve());
  await PLAYERS.reduce(async (previous, name) => {
    await previous;
    await rowAction(page, name, 'Join');
    await expect(page.getByTestId(`seated-row-${name}`)).toBeVisible();
  }, Promise.resolve());
};

test('demo#3 the console in testnet mode plays a game through the local backend and the contracts on a sandbox chain, and shows the Timeout of the backend', async ({
  page,
}) => {
  await seatTwoPlayers(page, '5 s');

  // Each round ends with its Shoot. The table balances and the pot keep the sum of the deposits.
  // A Timeout that ends a round before its Shoot does not count. The test plays one more round in its place.
  const shotRounds = await playRounds(page, ROUNDS, ROUNDS + 2);
  const lateTimeouts = await timeoutRounds(page);
  expect(shotRounds.filter((round) => !lateTimeouts.has(round)), 'the rounds that end with a Shoot').toHaveLength(ROUNDS);
  const balances = await Promise.all(PLAYERS.map((name) => tableBalance(page, name)));
  const pot = Math.round(Number(await page.getByTestId('pot-size').textContent()) * CENTS);
  expect(balances.reduce((sum, balance) => sum + balance, pot)).toBe(PLAYERS.length * Number(DEPOSIT) * CENTS);

  // The player on turn does not act. The backend sends a Timeout: the last-Timeout value shows "sent"
  // and then "confirmed" with the round id, and the turn moves on to the next round. Only the
  // successful table transaction in the trace of the Timeout makes it "confirmed".
  await expect(page.getByTestId('turn-player')).toBeVisible();
  const idleRound = await roundIdOf(page);
  await expect(lastTimeoutValue(page)).toHaveText(`confirmed · round ${idleRound}`);
  const texts = await page.evaluate(() => window.__lastTimeoutTexts);
  const sent = texts.indexOf(`sent · round ${idleRound}`);
  expect(sent, `the last-Timeout texts ${JSON.stringify(texts)}`).toBeGreaterThanOrEqual(0);
  expect(texts.indexOf(`confirmed · round ${idleRound}`)).toBeGreaterThan(sent);
  await expect.poll(() => roundIdOf(page)).toBeGreaterThan(idleRound);
});

test('demo#3 demo#7 demo#8 the round history shows an entry for each played round, a Deposit above the wallet balance shows 47 BalanceError, and a Join that the table refuses shows the reaction of its exit code in place of ok', async ({
  page,
}) => {
  await seatTwoPlayers(page, '15 s');

  const shotRounds = await playRounds(page, ROUNDS, ROUNDS + 2);
  await Promise.all(
    shotRounds.map(async (round) => {
      await expect(page.locator(`[data-testid="history-entry"][data-round-id="${round}"]`)).toHaveCount(1);
    }),
  );
  expect(shotRounds).toHaveLength(ROUNDS);

  // Carol holds 200 DGS in her wallet. Her jetton wallet refuses a Deposit of 250 DGS with 47 before
  // the table gets a message, and the backend finds that failed transaction in the trace.
  await expect(playerRow(page, BENCH_PLAYER)).toBeVisible();
  await page.getByTestId(`wallet-balance-${BENCH_PLAYER}`).click();
  const popover = page.getByRole('dialog');
  await popover.getByRole('textbox').fill('250');
  await popover.getByRole('button', { name: 'Deposit', exact: true }).click();
  await expect(page.getByTestId(`row-result-${BENCH_PLAYER}`)).toHaveText('47 BalanceError');
  await expect(popover.getByTestId('popover-result')).toContainText('47 BalanceError');
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);

  // Carol on the bench has no player balance, less than one blind: the table refuses her Join with 1203.
  await rowAction(page, BENCH_PLAYER, 'Join');
  await expect(page.getByTestId(`row-result-${BENCH_PLAYER}`)).toHaveText('1203 JoinBelowBlind');
  await expect(page.getByTestId(`row-result-${BENCH_PLAYER}-why`)).toContainText(BENCH_PLAYER);
  await expect(page.getByTestId(`seated-row-${BENCH_PLAYER}`)).toHaveCount(0);
});
