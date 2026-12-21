import { defineConfig, devices } from '@playwright/test';

// The smoke check of the local demo (demo.md *Local demo*, *Acceptance criteria*). The test starts
// `bun run demo:local` itself and reads the URL that the command prints, so this config has no
// `webServer` list.

// `acton build` in a checkout with no Acton build, the start of the three servers, one Deposit, and
// the stop. Provisional, not measured.
const TEST_TIMEOUT_MS = 600_000;
// One page state can wait for several reads of the backend: the console object reads the chain about
// every 5 s. The same limit as the full-stack test. Provisional, not measured.
const EXPECT_TIMEOUT_MS = 30_000;

export default defineConfig({
  testDir: 'e2e-demo',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  timeout: TEST_TIMEOUT_MS,
  expect: { timeout: EXPECT_TIMEOUT_MS },
  reporter: process.env.CI ? 'github' : 'list',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
