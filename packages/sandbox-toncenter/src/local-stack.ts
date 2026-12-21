import { fileURLToPath } from 'node:url';
import type { StackServer } from './stack';

// The three servers of a local run (architecture.md *Local run*): the toncenter adapter with the sandbox
// chain, the backend in workerd through `cf dev`, and the console build in testnet mode. The full-stack
// test (`apps/web/playwright.fullstack.config.ts`) and the local demo (`demo-local.ts`) start this list,
// each with its own ports. The servers start in list order, and each one waits for the one before it.
// This file imports no JSON: the config loader of Playwright reads no JSON import.

/** The ports of one local run. */
export interface LocalPorts {
  readonly adapter: number;
  readonly backend: number;
  readonly console: number;
}

/**
 * The Vite mode of the console build: `fullstack` for the full-stack test, `demo` for the local demo.
 * Only the mode `demo` holds the fixed test keys (`apps/web/vite.config.ts`).
 */
export type ConsoleBuild = 'fullstack' | 'demo';

/** The ports of the full-stack test. Not 4173: the port of the browser tests of `playwright.config.ts`. */
export const FULLSTACK_PORTS: LocalPorts = { adapter: 8790, backend: 8791, console: 4175 };
/** The ports of the local demo. They differ from the ports of the full-stack test, so both can run at the same time. */
export const DEMO_PORTS: LocalPorts = { adapter: 8780, backend: 8781, console: 4180 };

// Vite listens on one address of localhost, and on macOS that can be ::1 only. A fixed host lets the
// port check find each server.
const HOST = '127.0.0.1';

const repoPath = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

/** The URL of the console of a local run. */
export const consoleUrl = (ports: LocalPorts): string => `http://${HOST}:${ports.console}`;

/** The URL of the backend of a local run. */
export const backendUrl = (ports: LocalPorts): string => `http://${HOST}:${ports.backend}`;

/**
 * The servers of one local run, in start order.
 *
 * @param ports - The ports of the run.
 * @param build - The Vite mode of the console build.
 * @returns The adapter, the backend and the console.
 */
export const localStackServers = (ports: LocalPorts, build: ConsoleBuild): readonly StackServer[] => [
  {
    // Seeds the chain, then writes the bindings of the backend to `apps/backend/.env.fullstack` (see serve.ts).
    name: 'adapter',
    command: 'bun run start',
    cwd: repoPath('packages/sandbox-toncenter'),
    env: { SANDBOX_TONCENTER_PORT: String(ports.adapter) },
    ready: { url: `http://127.0.0.1:${ports.adapter}/api/v3/masterchainInfo` },
  },
  {
    // `cf dev` runs the Worker in workerd with the bindings of `.env.fullstack` and empty Durable
    // Object storage (apps/backend/vite.config.ts). The full-stack test and the local demo each run
    // this command in `apps/backend` with the mode `fullstack`. The process lock of Vite allows only
    // one such dev server, so the command bypasses it.
    name: 'backend',
    command: `bunx cf dev --mode fullstack -- --host ${HOST} --port ${ports.backend} --strictPort --bypass-lock`,
    cwd: repoPath('apps/backend'),
    env: {},
    ready: { host: HOST, port: ports.backend },
  },
  {
    name: 'console',
    command: `bun run build --mode ${build} && bun run preview --mode ${build} --host ${HOST} --port ${ports.console} --strictPort`,
    cwd: repoPath('apps/web'),
    env: { VITE_STDG_MODE: 'testnet', VITE_STDG_BACKEND_URL: backendUrl(ports) },
    ready: { url: consoleUrl(ports) },
  },
];
