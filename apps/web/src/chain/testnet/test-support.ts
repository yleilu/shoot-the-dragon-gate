import { CLIENT_VERSION } from '../../version';
import type { Clock, Timer } from '../clock';
import type { ChainConnection } from '../types';
import type { Connect, SocketLike } from './channel';
import { createTestnetChain } from './connection';
import { START_MS } from './fake-messages';

export { FEE_PRICES, START_MS, TABLE_A, TABLE_B, consoleMessage, stateMessage, tableState } from './fake-messages';

/** A fake WebSocket. The test plays the backend: it opens, sends and closes it. */
export interface FakeSocket extends SocketLike {
  readonly url: string;
  /** Each text that the console sent. */
  readonly sent: string[];
  readonly closed: boolean;
  /** Opens the socket and sends the hello message with `version`. */
  readonly openWith: (version?: string) => void;
  readonly receive: (message: unknown) => void;
  readonly closeWith: (code: number, reason: string) => void;
}

const createFakeSocket = (url: string): FakeSocket => {
  const sent: string[] = [];
  let closed = false;
  const socket: FakeSocket = {
    url,
    sent,
    get closed() {
      return closed;
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data) => {
      sent.push(data);
    },
    close: () => {
      closed = true;
    },
    openWith: (version = CLIENT_VERSION) => {
      if (socket.onopen !== null) {
        socket.onopen();
      }
      socket.receive({ kind: 'hello', version });
    },
    receive: (message) => {
      if (socket.onmessage !== null) {
        socket.onmessage({ data: JSON.stringify(message) });
      }
    },
    closeWith: (code, reason) => {
      closed = true;
      if (socket.onclose !== null) {
        socket.onclose({ code, reason });
      }
    },
  };

  return socket;
};

interface TimerJob {
  readonly ms: number;
  next: number;
  readonly run: () => void;
}

/** A clock and a timer that move only through `advance`. A job runs at each multiple of its interval. */
export interface FakeTime extends Clock, Timer {
  readonly advance: (ms: number) => void;
}

export const createFakeTime = (startMs: number = START_MS): FakeTime => {
  let now = startMs;
  const jobs = new Set<TimerJob>();

  // Runs the due jobs in the order of their times, also a job that a job adds.
  const advance = (ms: number): void => {
    const end = now + ms;
    const due = (): TimerJob | undefined => [...jobs].filter(({ next }) => next <= end).sort((a, b) => a.next - b.next)[0];
    let job = due();
    while (job !== undefined) {
      now = job.next;
      job.next += job.ms;
      job.run();
      job = due();
    }
    now = end;
  };

  return {
    now: () => now,
    every: (ms, run) => {
      const job = { ms, next: now + ms, run };
      jobs.add(job);

      return () => {
        jobs.delete(job);
      };
    },
    advance,
  };
};

export interface TestnetTestChain {
  readonly chain: ChainConnection;
  readonly time: FakeTime;
  /** Each socket that the console opened, in the order of the opens. */
  readonly sockets: readonly FakeSocket[];
  /** The sockets of one path, for example `/console` or `/tables/<address>`. */
  readonly socketsOf: (path: string) => readonly FakeSocket[];
}

/** A `Storage` in memory. */
const memoryStorage = (): Storage => {
  const items = new Map<string, string>();

  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
};

export const BACKEND_URL = 'https://backend.test';

/** Starts the testnet chain connection on fake sockets, a fake clock and a fake timer. */
export const startTestnetChain = async (): Promise<TestnetTestChain> => {
  const time = createFakeTime();
  const sockets: FakeSocket[] = [];
  const connect: Connect = (url) => {
    const socket = createFakeSocket(url);
    sockets.push(socket);

    return socket;
  };
  const chain = await createTestnetChain({ backendUrl: BACKEND_URL, clock: time, timer: time, storage: memoryStorage(), connect });
  const socketsOf = (path: string): readonly FakeSocket[] =>
    sockets.filter(({ url }) => decodeURIComponent(new URL(url).pathname) === path);

  return { chain, time, sockets, socketsOf };
};

/** The last socket of a path. Fails the test when the console opened none. */
export const lastSocket = ({ socketsOf }: TestnetTestChain, path: string): FakeSocket => {
  const socket = socketsOf(path).at(-1);
  if (socket === undefined) {
    throw new Error(`The console opened no socket to ${path}`);
  }

  return socket;
};
