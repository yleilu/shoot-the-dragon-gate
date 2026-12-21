import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'bun:test';
import { isListening, startStack } from './stack';
import type { StackServer } from './stack';

// The start and the stop of the servers of the local demo (demo.md *Local demo*, items 3 and 8), with
// fake servers. Each server runs as `sh -c <command>`, so the fake server is a grandchild of the stack.

const FIXTURE = fileURLToPath(new URL('./stack.fixture.ts', import.meta.url));
const HOST = '127.0.0.1';
// The start of one `bun` process on a loaded machine. Provisional, not measured.
const READY_TIMEOUT_MS = 20_000;
// The stop of one fake server after a SIGTERM. A server that ignores SIGTERM gets a SIGKILL after it.
const STOP_TIMEOUT_MS = 2_000;
const LIMITS = { readyTimeoutMs: READY_TIMEOUT_MS, stopTimeoutMs: STOP_TIMEOUT_MS };
const TEST_TIMEOUT_MS = 60_000;

/** A port that no process listens on at the time of the call. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, HOST, () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === 'string') {
          reject(new Error('The test server has no port'));

          return;
        }
        resolve(address.port);
      });
    });
  });

const fakeServer = (name: string, port: number, flags = ''): StackServer => ({
  name,
  // The `&&` keeps the shell as the parent, as in the console command of the local demo.
  command: `bun run ${FIXTURE} ${port} ${flags} && exit 0`,
  cwd: process.cwd(),
  env: {},
  ready: { url: `http://${HOST}:${port}/` },
});

/** Waits until a fake server listens on its port, with the ready time limit. */
const pollReady = async (port: number): Promise<void> => {
  const end = Date.now() + READY_TIMEOUT_MS;
  while (!(await isListening(HOST, port))) {
    if (Date.now() > end) {
      throw new Error(`No server listens on port ${port}`);
    }
    await Bun.sleep(100);
  }
};

const listening = (ports: readonly number[]): Promise<readonly boolean[]> => Promise.all(ports.map((port) => isListening(HOST, port)));

describe('local demo stack', () => {
  test(
    'demo#9 the stack starts each server in order and a stop leaves no server on its port',
    async () => {
      const ports = [await freePort(), await freePort()];
      const stack = await startStack([fakeServer('first', ports[0] ?? 0), fakeServer('second', ports[1] ?? 0)], LIMITS);

      expect(await listening(ports)).toEqual([true, true]);
      await stack.stop();

      expect(await listening(ports)).toEqual([false, false]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'demo#9 a server that ignores SIGTERM stops after the stop time limit',
    async () => {
      const port = await freePort();
      const stack = await startStack([fakeServer('stubborn', port, '--ignore-term')], LIMITS);

      await stack.stop();

      expect(await isListening(HOST, port)).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'demo#9 a stop removes a listener that runs outside the process group of its server',
    async () => {
      const port = await freePort();
      const stack = await startStack([fakeServer('outside', port, '--outside-listener')], LIMITS);

      await stack.stop();

      expect(await isListening(HOST, port)).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'demo#9 a server that exits before it is ready fails the start, and the stack stops the servers before it',
    async () => {
      const port = await freePort();
      const broken: StackServer = { name: 'broken', command: 'exit 3', cwd: process.cwd(), env: {}, ready: { host: HOST, port: await freePort() } };

      const start = startStack([fakeServer('first', port), broken], LIMITS);

      expect(start).rejects.toThrow('broken exited with code 3 before it was ready');
      await start.catch(() => undefined);
      expect(await isListening(HOST, port)).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'demo#9 a server that exits after the start ends the stack with its name',
    async () => {
      const port = await freePort();
      const stack = await startStack([fakeServer('first', port)], LIMITS);
      const ended = stack.ended;

      // Outside the stack, as a crash: a SIGKILL of the fake server only, not of its group.
      Bun.spawnSync(['pkill', '-KILL', '-f', `${FIXTURE} ${port}`]);

      expect(await ended).toStartWith('first exited with ');
      await stack.stop();
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'demo#9 an abort during the start stops the servers that started, and fails the start',
    async () => {
      const ports = [await freePort(), await freePort()];
      const abort = new AbortController();
      // The second server never gets ready, so the start waits on it until the abort.
      const silent: StackServer = { name: 'silent', command: 'sleep 30', cwd: process.cwd(), env: {}, ready: { host: HOST, port: ports[1] ?? 0 } };

      const start = startStack([fakeServer('first', ports[0] ?? 0), silent], LIMITS, abort.signal);
      await pollReady(ports[0] ?? 0);
      abort.abort();

      expect(start).rejects.toThrow('The start of the stack stopped on an abort');
      await start.catch(() => undefined);
      expect(await listening(ports)).toEqual([false, false]);
      expect(Bun.spawnSync(['pgrep', '-f', `^sleep 30$`]).exitCode).toBe(1);
    },
    TEST_TIMEOUT_MS,
  );
});

