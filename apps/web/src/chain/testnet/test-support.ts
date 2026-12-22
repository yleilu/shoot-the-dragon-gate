import { beginCell, Cell, loadMessage, loadOutList } from '@ton/core';
import type { Message, MessageRelaxed } from '@ton/core';
import type { ActivityReport, ConsoleHello, ConsoleMessage, RelayResponse, WalletMessage } from '@stdg/backend-api';
import { CLIENT_VERSION } from '../../version';
import type { Clock, Timer } from '../clock';
import type { ChainConnection } from '../types';
import type { ActivityMonitor } from './activity';
import type { Connect, SocketLike } from './channel';
import type { Fetch } from './relay-client';
import { createTestnetChain } from './connection';
import type { LocalDemo } from './connection';
import { START_MS, TABLE_A, consoleMessage } from './fake-messages';

export { FEE_PRICES, JETTON_MASTER, LOBBY, START_MS, TABLE_A, TABLE_B, consoleMessage, predictionField, removedPrediction, stateMessage, tableState } from './fake-messages';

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
  /** A job of `after` runs one time. */
  readonly once: boolean;
}

/** A clock and a timer that move only through `advance`. A job of `every` runs at each multiple of its interval, and a job of `after` runs one time. */
export interface FakeTime extends Clock, Timer {
  readonly advance: (ms: number) => void;
  /** The number of jobs that did not stop yet. */
  readonly pending: () => number;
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
      if (job.once) {
        jobs.delete(job);
      }
      job.run();
      job = due();
    }
    now = end;
  };

  return {
    now: () => now,
    every: (ms, run) => {
      const job = { ms, next: now + ms, run, once: false };
      jobs.add(job);

      return () => {
        jobs.delete(job);
      };
    },
    after: (ms, run) => {
      const job = { ms, next: now + ms, run, once: true };
      jobs.add(job);

      return () => {
        jobs.delete(job);
      };
    },
    advance,
    pending: () => jobs.size,
  };
};

/** An activity monitor that the test controls. The state is active at the start. */
export interface FakeActivity extends ActivityMonitor {
  /** Changes the state and runs each listener, as a change of the page does. The same state twice runs no listener. */
  readonly change: (state: ActivityReport['state']) => void;
}

export const createFakeActivity = (): FakeActivity => {
  let state: ActivityReport['state'] = 'active';
  const listeners = new Set<(state: ActivityReport['state']) => void>();

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    stop: () => listeners.clear(),
    change: (next) => {
      if (next === state) return;

      state = next;
      for (const listener of [...listeners]) listener(state);
    },
  };
};

export interface TestnetTestChain {
  readonly chain: ChainConnection;
  readonly storage: Storage;
  /** Each BOC that the relay got, in the order of the sends. */
  readonly relayed: readonly Cell[];
  /** The number of reloads of the page that the connection asked for. */
  readonly reloads: () => number;
  readonly time: FakeTime;
  /** The activity monitor of the page. */
  readonly activity: FakeActivity;
  /** The number of relay requests that the connection ended with an abort signal. */
  readonly relayAborts: () => number;
  /** Each socket that the console opened, in the order of the opens. */
  readonly sockets: readonly FakeSocket[];
  /** The sockets of one path, for example `/console` or `/tables/<address>`. */
  readonly socketsOf: (path: string) => readonly FakeSocket[];
}

/** A `Storage` in memory. */
export const memoryStorage = (): Storage => {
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

export interface TestnetTestOptions {
  /** The storage of the keys. The default is a new empty storage. */
  readonly storage?: Storage;
  /** The answer of the fake relay to each BOC, `'unreachable'` for a failed request, or `'never'` for a request that gets no answer until its abort signal. The default accepts it. */
  readonly relayAnswer?: (boc: Cell) => RelayResponse | 'unreachable' | 'never';
  /** The local demo values of the console build. The default is no local demo. */
  readonly localDemo?: LocalDemo;
}

/** Starts the testnet chain connection on fake sockets, a fake relay, a fake clock and a fake timer. */
export const startTestnetChain = async (options: TestnetTestOptions = {}): Promise<TestnetTestChain> => {
  const { storage = memoryStorage(), relayAnswer = () => ({ ok: true, hash: '00' }), localDemo } = options;
  const time = createFakeTime();
  const activity = createFakeActivity();
  const sockets: FakeSocket[] = [];
  const relayed: Cell[] = [];
  let reloads = 0;
  let aborts = 0;
  const connect: Connect = (url) => {
    const socket = createFakeSocket(url);
    sockets.push(socket);

    return socket;
  };
  const relayFetch: Fetch = async (url, { body, signal }) => {
    if (url !== `${BACKEND_URL}/relay`) {
      throw new Error(`The connection sent a request to ${url}`);
    }
    const { boc }: { readonly boc: string } = JSON.parse(body);
    const cell = Cell.fromBase64(boc);
    relayed.push(cell);
    const answer = relayAnswer(cell);
    if (answer === 'unreachable') {
      throw new TypeError('Failed to fetch');
    }
    if (answer === 'never') {
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          aborts += 1;
          reject(new DOMException('The request was aborted', 'AbortError'));
        });
      });
    }

    return { json: async () => answer };
  };
  const chain = await createTestnetChain({
    backendUrl: BACKEND_URL,
    clock: time,
    timer: time,
    storage,
    localDemo,
    connect,
    fetch: relayFetch,
    activity,
    reload: () => {
      reloads += 1;
    },
  });
  const socketsOf = (path: string): readonly FakeSocket[] =>
    sockets.filter(({ url }) => decodeURIComponent(new URL(url).pathname) === path);

  return { chain, storage, relayed, reloads: () => reloads, time, activity, relayAborts: () => aborts, sockets, socketsOf };
};

/** The last socket of a path. Fails the test when the console opened none. */
export const lastSocket = ({ socketsOf }: TestnetTestChain, path: string): FakeSocket => {
  const socket = socketsOf(path).at(-1);
  if (socket === undefined) {
    throw new Error(`The console opened no socket to ${path}`);
  }

  return socket;
};

const SIGNATURE_BITS = 512;

/** A signed request of wallet v5r1, read back from its external message. */
export interface SignedRequest {
  readonly message: Message;
  readonly validUntil: number;
  readonly seqno: number;
  /** The signed part of the body: each bit and each ref before the signature. */
  readonly signedPart: Cell;
  readonly signature: Buffer;
  /** The internal messages of the send actions. */
  readonly internals: readonly MessageRelaxed[];
}

/** Reads the external message of a signed request of wallet v5r1: the header, the signature and the internal messages. */
export const readSigned = (boc: Cell): SignedRequest => {
  const message = loadMessage(boc.beginParse());
  const body = message.body.beginParse();
  const bits = body.loadBits(body.remainingBits - SIGNATURE_BITS);
  const refs = Array.from({ length: body.remainingRefs }, () => body.loadRef());
  const signedPart = refs.reduce((builder, ref) => builder.storeRef(ref), beginCell().storeBits(bits)).endCell();
  const signature = body.loadBuffer(SIGNATURE_BITS / 8);
  const header = signedPart.beginParse();
  // The opcode and the wallet id.
  header.skip(64);
  const validUntil = header.loadUint(32);
  const seqno = header.loadUint(32);
  const actions = header.loadMaybeRef();
  const internals = actions === null ? [] : loadOutList(actions.beginParse()).flatMap((action) => (action.type === 'sendMsg' ? [action.outMsg] : []));

  return { message, validUntil, seqno, signedPart, signature, internals };
};

/** The one internal message of a signed request: its target, its TON and its body. Fails the test for another count. */
export const internalOf = (boc: Cell): { readonly to: string; readonly value: bigint; readonly body: Cell } => {
  const { internals } = readSigned(boc);
  const [first] = internals;
  if (internals.length !== 1 || first === undefined || first.info.type !== 'internal') {
    throw new Error(`The request holds ${internals.length} messages, not one internal message`);
  }

  return { to: first.info.dest.toRawString(), value: first.info.value.coins, body: first.body };
};

/** The addresses of the console hello that the console sent on its channel. */
export const helloAddresses = (test: TestnetTestChain): readonly string[] => {
  const [first] = lastSocket(test, '/console').sent;
  if (first === undefined) {
    throw new Error('The console sent no hello');
  }
  const hello: ConsoleHello = JSON.parse(first);

  return hello.addresses;
};

/**
 * Opens the console channel and sends one console message with one wallet entry for each hello
 * address: seqno `index`, `index + 1` TON and `(index + 1) * 10` DGS. `wallet` changes the entries.
 */
export const openConsoleChannel = (
  test: TestnetTestChain,
  tables: readonly string[] = [TABLE_A],
  wallet: (entry: WalletMessage, index: number) => WalletMessage = (entry) => entry,
  overrides: Partial<ConsoleMessage> = {},
): void => {
  const socket = lastSocket(test, '/console');
  socket.openWith();
  const wallets = helloAddresses(test).map((address, index) =>
    wallet({ address, seqno: index, ton: `${index + 1}000000000`, dgs: `${(index + 1) * 10}000000000` }, index),
  );
  socket.receive(consoleMessage({ tables, wallets, ...overrides }));
};
