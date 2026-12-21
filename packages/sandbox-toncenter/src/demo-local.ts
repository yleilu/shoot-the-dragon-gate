import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consoleUrl, DEMO_PORTS, localStackServers } from './local-stack';
import { startStack } from './stack';

// The command `bun run demo:local` (demo.md *Local demo*): the console in testnet mode with the local
// backend and the sandbox chain, on the ports of the local demo. It runs `acton build` first when
// `contracts/build` holds no output of the Acton build. On SIGINT, SIGTERM or SIGHUP it stops all three servers.

// The start of each server: the seed of the chain, the first start of workerd, and the console build.
// The same limit as the full-stack test. Provisional, not measured.
const READY_TIMEOUT_MS = 120_000;
// The stop of Vite and workerd after a SIGTERM. The same limit as the full-stack test. Provisional, not measured.
const STOP_TIMEOUT_MS = 10_000;

const CONTRACTS = fileURLToPath(new URL('../../../contracts', import.meta.url));
// The build files that the console and the adapter load (`packages/contracts-ts/src/code.ts`).
const BUILD_FILES = ['GameLobby', 'GameTable', 'TestGameTable', 'JettonMinter', 'JettonWallet'].map((name) => join(CONTRACTS, 'build', `${name}.json`));
// The install folder of Acton when its installer changes no shell profile (repository.md *Acton*).
const ACTON_HOME_BIN = join(homedir(), '.acton', 'bin', 'acton');

const actonCommand = (): string | null => Bun.which('acton') ?? (existsSync(ACTON_HOME_BIN) ? ACTON_HOME_BIN : null);

const buildContracts = async (abort: AbortSignal): Promise<void> => {
  if (BUILD_FILES.every((file) => existsSync(file))) {
    return;
  }
  const acton = actonCommand();
  if (acton === null) {
    throw new Error('contracts/build has no Acton build, and no acton command is on PATH or in ~/.acton/bin. Install Acton 1.2.1.');
  }
  console.log('contracts/build has no Acton build. Running acton build.');
  const build = Bun.spawn([acton, 'build'], { cwd: CONTRACTS, stdio: ['ignore', 'inherit', 'inherit'] });
  abort.addEventListener('abort', () => build.kill());
  const exitCode = await build.exited;
  if (exitCode !== 0 && !abort.aborted) {
    throw new Error(`acton build exited with code ${exitCode}`);
  }
};

const main = async (): Promise<number> => {
  const abort = new AbortController();
  const signalled = new Promise<NodeJS.Signals>((resolve) => {
    const onSignal = (signal: NodeJS.Signals): void => {
      abort.abort();
      resolve(signal);
    };
    // SIGHUP comes when the viewer closes the terminal.
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    process.on('SIGHUP', onSignal);
  });

  await buildContracts(abort.signal);
  if (abort.signal.aborted) {
    return 0;
  }
  const limits = { readyTimeoutMs: READY_TIMEOUT_MS, stopTimeoutMs: STOP_TIMEOUT_MS };
  const stack = await startStack(localStackServers(DEMO_PORTS, 'demo'), limits, abort.signal).catch((error: unknown) => {
    // A signal during the start: the stack stopped the servers that started.
    if (abort.signal.aborted) {
      return null;
    }
    throw error;
  });
  if (stack === null) {
    return 0;
  }
  console.log('The local demo runs at %s', consoleUrl(DEMO_PORTS));
  console.log('Press Ctrl-C to stop it.');

  const end = await Promise.race([signalled.then((signal) => ({ signal })), stack.ended.then((message) => ({ message }))]);
  await stack.stop();
  if ('message' in end) {
    console.error('The local demo stopped: %s', end.message);

    return 1;
  }
  console.log('The local demo stopped on %s.', end.signal);

  return 0;
};

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error('The local demo failed: %s', error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
