import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// The browser tests share the machine with other work. With the default of 4 workers on 8 cores,
// tests ran past the 30 s test budget under a load average of 80 to 100. A measurement of the full
// suite gave 286 s with 3 workers and 243 s with 2 workers, both green.
const LOCAL_WORKERS = 2;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  workers: process.env.CI ? 1 : LOCAL_WORKERS,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `bun run build && bun run preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
