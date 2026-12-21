import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { connect } from 'node:net';

// Starts the servers of the local demo in order and stops all of them (demo.md *Local demo*, items 3
// and 8). Each server runs as `sh -c <command>` in its own process group, so a stop reaches each
// process that the command starts, also after a shell `&&`.

/** The readiness signal of a server: an HTTP answer of a URL, or a listener on a TCP port. */
export type Readiness = { readonly url: string } | { readonly host: string; readonly port: number };

/** One server of the stack. */
export interface StackServer {
  readonly name: string;
  /** A shell command. */
  readonly command: string;
  /** The absolute working folder of the command. */
  readonly cwd: string;
  /** The values that the command gets in addition to the environment of this process. */
  readonly env: Readonly<Record<string, string>>;
  readonly ready: Readiness;
}

/** The time limits of the stack. */
export interface StackLimits {
  /** The time from the spawn of one server to its readiness. */
  readonly readyTimeoutMs: number;
  /** The time from the SIGTERM of one server to its exit. After it, the server gets a SIGKILL. */
  readonly stopTimeoutMs: number;
}

/** The started stack. */
export interface RunningStack {
  /** Stops each server in the reverse order of the start, and waits until no server listens on its port. */
  readonly stop: () => Promise<void>;
  /** Resolves with a message when a server exits before a stop. */
  readonly ended: Promise<string>;
}

// The interval of the readiness check and of the port check after a stop. Each check has a time limit.
const POLL_MS = 250;
// The HTTP answers of a ready URL, as Playwright reads them for its `webServer` list.
const READY_STATUS_MAX = 403;

interface Started {
  readonly server: StackServer;
  readonly child: ChildProcess;
  readonly exit: Promise<string>;
}

const exitText = (name: string, code: number | null, signal: NodeJS.Signals | null): string =>
  signal === null ? `${name} exited with code ${code ?? 'none'}` : `${name} exited with signal ${signal}`;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Checks whether a process listens on a TCP port.
 *
 * @param host - The host of the port.
 * @param port - The port.
 * @returns `true` when a connection opens.
 */
export const isListening = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });

const portOf = (ready: Readiness): { readonly host: string; readonly port: number } => {
  if ('host' in ready) {
    return ready;
  }
  const { hostname, port } = new URL(ready.url);

  return { host: hostname === 'localhost' ? '127.0.0.1' : hostname, port: Number(port) };
};

const isReady = async (ready: Readiness): Promise<boolean> => {
  if ('host' in ready) {
    return isListening(ready.host, ready.port);
  }
  try {
    const response = await fetch(ready.url);

    return response.status <= READY_STATUS_MAX;
  } catch {
    return false;
  }
};

/** Polls `check` until it gives `true`. Gives `false` at the time limit. */
const pollUntil = async (check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) {
      return true;
    }
    await delay(POLL_MS);
  }

  return check();
};

const spawnServer = (server: StackServer): Started => {
  const child = spawn('sh', ['-c', server.command], {
    cwd: server.cwd,
    env: { ...process.env, ...server.env },
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const exit = new Promise<string>((resolve) => {
    child.once('exit', (code, signal) => resolve(exitText(server.name, code, signal)));
  });

  return { server, child, exit };
};

/** Sends a signal to the process group of a server. Gives `false` when the group has no process left. */
const signalGroup = ({ child }: Started, signal: NodeJS.Signals | 0): boolean => {
  if (child.pid === undefined) {
    return false;
  }
  try {
    process.kill(-child.pid, signal);

    return true;
  } catch {
    return false;
  }
};

/** The ids of the processes that listen on a TCP port, from `lsof`. With no `lsof`, the list is empty. */
const listenersOf = (port: number): readonly number[] => {
  const { stdout } = spawnSync('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });

  return (stdout ?? '')
    .split('\n')
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0 && pid !== process.pid);
};

const hasExited = ({ child }: Started): boolean => child.exitCode !== null || child.signalCode !== null;

/** Polls until the process group of the server has no process left. Gives `false` at the time limit. */
const groupEnds = async (started: Started, timeoutMs: number): Promise<boolean> => {
  await Promise.race([started.exit, delay(timeoutMs)]);

  return pollUntil(async () => !signalGroup(started, 0), timeoutMs);
};

const stopServer = async (started: Started, { stopTimeoutMs }: StackLimits): Promise<void> => {
  const { server } = started;
  // The shell of the command can exit at once and leave its children in the group. So the stop waits
  // for the group, not only for the shell.
  if (signalGroup(started, 'SIGTERM') && !(await groupEnds(started, stopTimeoutMs))) {
    signalGroup(started, 'SIGKILL');
    if (!(await groupEnds(started, stopTimeoutMs))) {
      throw new Error(`${server.name} has a process left after a SIGKILL`);
    }
  }
  // A process outside the group can hold the port: `cf dev` starts Vite in its own process group, and
  // passes the SIGTERM on to it. A slow stop of Vite or a crash of `cf` leaves that listener. After the
  // time limit, the stop kills each process that still listens on the port.
  const { host, port } = portOf(server.ready);
  const portClosed = (): Promise<boolean> => pollUntil(async () => !(await isListening(host, port)), stopTimeoutMs);
  if (await portClosed()) {
    return;
  }
  listenersOf(port).forEach((pid) => {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // The process exited after the search.
    }
  });
  if (!(await portClosed())) {
    throw new Error(`${server.name} still listens on port ${port} after its stop`);
  }
};

const stopAll = async (started: readonly Started[], limits: StackLimits): Promise<void> => {
  const errors: unknown[] = [];
  for (const server of [...started].reverse()) {
    await stopServer(server, limits).catch((error: unknown) => errors.push(error));
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, 'The stack did not stop each server');
  }
};

/**
 * Starts the servers in list order. Each server starts after the server before it is ready.
 *
 * @param servers - The servers, in start order.
 * @param limits - The time limits of the start and of the stop.
 * @param abort - An abort of the start, for example on a Ctrl-C. The servers run in their own process groups, so a Ctrl-C of the terminal does not reach them.
 * @returns The running stack. A server that exits or is not ready in time fails the start, and so does an abort. Each failure stops the servers that started.
 */
export const startStack = async (servers: readonly StackServer[], limits: StackLimits, abort?: AbortSignal): Promise<RunningStack> => {
  const started: Started[] = [];
  const aborted = (): boolean => abort !== undefined && abort.aborted;
  for (const server of servers) {
    const current = spawnServer(server);
    started.push(current);
    const ready = await pollUntil(async () => aborted() || hasExited(current) || (await isReady(server.ready)), limits.readyTimeoutMs);
    const failure = aborted()
      ? 'The start of the stack stopped on an abort'
      : hasExited(current)
        ? `${await current.exit} before it was ready`
        : ready
          ? null
          : `${server.name} was not ready after ${limits.readyTimeoutMs} ms`;
    if (failure !== null) {
      await stopAll(started, limits).catch(() => undefined);
      throw new Error(failure);
    }
  }
  let stopping = false;
  const ended = Promise.race(started.map(({ exit }) => exit)).then((text) => (stopping ? new Promise<string>(() => {}) : text));

  return {
    stop: () => {
      stopping = true;

      return stopAll(started, limits);
    },
    ended,
  };
};
