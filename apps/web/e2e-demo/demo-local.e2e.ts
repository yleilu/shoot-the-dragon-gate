import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Address } from '@ton/core';
import { expect, test, type Page } from '@playwright/test';
import type { TestKeyExport } from '../../../packages/sandbox-toncenter/src/keys';
import { DEMO_PORTS } from '../../../packages/sandbox-toncenter/src/local-stack';
import { isListening } from '../../../packages/sandbox-toncenter/src/stack';
import { openTablePage, tableRows } from '../e2e/support/lobby';
import { deposit } from '../e2e/support/table';

// The smoke check of the local demo (demo.md *Acceptance criteria*, intent 9). It runs the command as a
// viewer does, opens the printed URL on a new browser profile, plays one Deposit and stops the command
// with SIGINT.

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
// The fixed keys of the sandbox toncenter adapter. The Playwright loader reads no JSON import.
const fixedKeys: TestKeyExport = JSON.parse(readFileSync(new URL('../../../packages/sandbox-toncenter/test-keys.json', import.meta.url), 'utf8'));
const FIXED_ADDRESSES = fixedKeys.wallets.map(({ address }) => Address.parse(address).toRawString());
const PLAYERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'] as const;
const READY_LINE = /^The local demo runs at (\S+)$/;
// The start of the command: `acton build` with no Acton build, the seed of the chain, the first start
// of workerd and the console build. Provisional, not measured.
const START_TIMEOUT_MS = 300_000;
// The stop of the three servers. The command gives each server 10 s after its SIGTERM and 10 s more
// for its port. Provisional, not measured.
const STOP_TIMEOUT_MS = 90_000;
const HOST = '127.0.0.1';
const PORTS = [DEMO_PORTS.adapter, DEMO_PORTS.backend, DEMO_PORTS.console];

interface Demo {
  readonly child: ChildProcess;
  /** The URL that the command printed. */
  readonly url: Promise<string>;
  /** The exit code of the command, or the signal that stopped it. */
  readonly exit: Promise<number | string>;
}

const startDemo = (): Demo => {
  const child = spawn('bun', ['run', 'demo:local'], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
  const exit = new Promise<number | string>((resolve) => {
    child.once('exit', (code, signal) => resolve(code ?? signal ?? 'none'));
  });
  const url = new Promise<string>((resolve, reject) => {
    const lines = createInterface({ input: child.stdout ?? process.stdin });
    lines.on('line', (line) => {
      process.stdout.write(`[demo] ${line}\n`);
      const match = READY_LINE.exec(line);
      if (match !== null && match[1] !== undefined) {
        resolve(match[1]);
      }
    });
    exit.then((code) => reject(new Error(`bun run demo:local exited with ${code} before it printed the URL`)));
  });

  return { child, url, exit };
};

const withLimit = <T>(work: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([work, new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error(`${what}: no result after ${ms} ms`)), ms))]);

/** The raw addresses of the 5 wallet rows of the lobby page. */
const walletAddresses = async (page: Page): Promise<readonly string[]> =>
  (await page.locator('[data-testid^="wallet-row-"] [title]').evaluateAll((spans) => spans.map((span) => span.getAttribute('title') ?? ''))).map(
    (address) => Address.parse(address).toRawString(),
  );

const amountOf = async (page: Page, testId: string): Promise<number> => Number((await page.getByTestId(testId).textContent()) ?? '0');

let demo: Demo | null = null;

test.afterAll(async () => {
  // A failed step leaves the command running. Stop it, so no server of it stays after the run.
  if (demo !== null && demo.child.exitCode === null && demo.child.signalCode === null) {
    demo.child.kill('SIGINT');
    await withLimit(demo.exit, STOP_TIMEOUT_MS, 'the stop of bun run demo:local');
  }
});

test('demo#9 bun run demo:local starts the local demo with funded fixed wallets, a Deposit shows ok, and SIGINT stops each server', async ({
  page,
}) => {
  expect(await Promise.all(PORTS.map((port) => isListening(HOST, port))), 'the ports of the local demo before the start').toEqual([false, false, false]);
  demo = startDemo();
  const url = await withLimit(demo.url, START_TIMEOUT_MS, 'the start of bun run demo:local');

  // A new browser profile: localStorage holds no keys, so the console writes the fixed test keys.
  await page.goto(url);
  await expect(page.getByTestId('chain-name')).toHaveText('local sandbox');
  await expect.poll(() => walletAddresses(page)).toEqual(FIXED_ADDRESSES);
  await PLAYERS.reduce(async (previous, name) => {
    await previous;
    await expect.poll(() => amountOf(page, `wallet-ton-${name}`), `the TON of ${name}`).toBeGreaterThan(0);
    await expect.poll(() => amountOf(page, `wallet-dgs-${name}`), `the DGS of ${name}`).toBeGreaterThan(0);
  }, Promise.resolve());

  // After a clear of the keys, the console writes the fixed test keys again.
  await page.getByRole('button', { name: 'Clear keys' }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('stdg.testKeys'))).not.toBeNull();
  await expect.poll(() => walletAddresses(page)).toEqual(FIXED_ADDRESSES);

  // One action through the page: open a table and deposit for one player.
  const form = page.getByTestId('open-form');
  await expect(form.getByRole('button', { name: 'Open table' })).toBeEnabled();
  const before = await tableRows(page).count();
  await form.getByRole('button', { name: 'Open table' }).click();
  await expect(tableRows(page)).toHaveCount(before + 1);
  await openTablePage(page, `Table #${before}`);
  await deposit(page, 'Alice', '10');

  demo.child.kill('SIGINT');
  expect(await withLimit(demo.exit, STOP_TIMEOUT_MS, 'the stop of bun run demo:local')).toBe(0);
  expect(await Promise.all(PORTS.map((port) => isListening(HOST, port))), 'the ports of the local demo after SIGINT').toEqual([false, false, false]);
});
