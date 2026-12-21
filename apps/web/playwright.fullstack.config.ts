import { defineConfig, devices } from '@playwright/test';

// The full-stack browser test: the console in testnet mode, the backend in workerd through `cf dev`, and
// the sandbox toncenter adapter with the compiled contracts. Each server runs on the local machine. The
// servers start in list order, and each one waits for the one before it.
const ADAPTER_PORT = 8790;
const BACKEND_PORT = 8791;
// Not 4173: the port of the browser tests of `playwright.config.ts`.
const CONSOLE_PORT = 4175;
// Vite listens on one address of localhost. A fixed host lets the port check of Playwright find it.
const BACKEND_HOST = '127.0.0.1';
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`;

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
  use: { baseURL: `http://localhost:${CONSOLE_PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Writes the bindings of the backend (see its serve.ts). The console build gets no contract address.
      command: 'bun run --cwd ../../packages/sandbox-toncenter start',
      env: { SANDBOX_TONCENTER_PORT: String(ADAPTER_PORT) },
      url: `http://127.0.0.1:${ADAPTER_PORT}/api/v3/masterchainInfo`,
      timeout: SERVER_TIMEOUT_MS,
      reuseExistingServer: false,
    },
    {
      // `cf dev` runs the Worker in workerd with the bindings of `.env.fullstack` and empty
      // Durable Object storage (apps/backend/vite.config.ts).
      command: `bunx cf dev --mode fullstack -- --host ${BACKEND_HOST} --port ${BACKEND_PORT} --strictPort`,
      cwd: '../backend',
      port: BACKEND_PORT,
      timeout: SERVER_TIMEOUT_MS,
      // cf starts Vite in its own process group. A SIGKILL of the group stops cf only, and Vite and
      // workerd keep the output pipes open, so the run never ends. cf passes a SIGTERM on to Vite.
      gracefulShutdown: { signal: 'SIGTERM', timeout: SHUTDOWN_TIMEOUT_MS },
      reuseExistingServer: false,
    },
    {
      command: `bun run build --mode fullstack && bun run preview --port ${CONSOLE_PORT} --strictPort`,
      env: { VITE_STDG_MODE: 'testnet', VITE_STDG_BACKEND_URL: BACKEND_URL },
      url: `http://localhost:${CONSOLE_PORT}`,
      timeout: SERVER_TIMEOUT_MS,
      reuseExistingServer: false,
    },
  ],
});
