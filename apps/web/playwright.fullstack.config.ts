import { defineConfig, devices } from '@playwright/test';

import { consoleUrl, FULLSTACK_PORTS, localStackServers } from '../../packages/sandbox-toncenter/src/local-stack';

// The full-stack browser test: the console in testnet mode, the backend in workerd through `cf dev`, and
// the sandbox toncenter adapter with the compiled contracts. Each server runs on the local machine. The
// servers and their start order come from `local-stack.ts`, which the local demo also starts.

// The run of one game, with 5 s turns and the start of the three servers outside it. Provisional, not measured.
const TEST_TIMEOUT_MS = 180_000;
// The start of each server: the seed of the chain, the first start of workerd, and the console build.
// Provisional, not measured.
const SERVER_TIMEOUT_MS = 120_000;
// One page state can wait for several reads of the backend: the console object reads the chain about
// every 5 s, and a table object about every 2 s. Provisional, not measured.
const EXPECT_TIMEOUT_MS = 30_000;
// The stop of Vite and workerd after a SIGTERM. Provisional, not measured.
const SHUTDOWN_TIMEOUT_MS = 10_000;

export default defineConfig({
  testDir: 'e2e-fullstack',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  timeout: TEST_TIMEOUT_MS,
  expect: { timeout: EXPECT_TIMEOUT_MS },
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: consoleUrl(FULLSTACK_PORTS) },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: localStackServers(FULLSTACK_PORTS, 'fullstack').map(({ name, command, cwd, env, ready }) => ({
    command,
    cwd,
    env,
    ...('url' in ready ? { url: ready.url } : { port: ready.port }),
    timeout: SERVER_TIMEOUT_MS,
    // cf starts Vite in its own process group. A SIGKILL of the group stops cf only, and Vite and
    // workerd keep the output pipes open, so the run never ends. cf passes a SIGTERM on to Vite.
    ...(name === 'backend' ? { gracefulShutdown: { signal: 'SIGTERM' as const, timeout: SHUTDOWN_TIMEOUT_MS } } : {}),
    reuseExistingServer: false,
  })),
});
