import { Address } from '@ton/core';
import type { ActivityReport } from '@stdg/backend-api';
import { listDurableObjectIds, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { activityOf } from '../src/activity';
import { until } from './until';

export type ActivityState = ActivityReport['state'];

/** A test address in the basechain whose 32 hash bytes all equal `byte`. */
export const addressOf = (byte: number): Address => new Address(0, Buffer.alloc(32, byte));

export interface ClientSocket {
  /** Resolves with the next message, parsed from JSON. */
  readonly next: () => Promise<unknown>;
  readonly closed: Promise<{ readonly code: number; readonly reason: string }>;
  readonly close: () => void;
  /** Sends a message as JSON. */
  readonly send: (message: unknown) => void;
  /** Takes each message that came and that no `next` took yet, with no wait. */
  readonly drain: () => unknown[];
  /** True while the WebSocket is open. A WebSocket that the server closed can send nothing. */
  readonly isOpen: () => boolean;
}

const openSockets: ClientSocket[] = [];

/**
 * Opens a WebSocket to the Worker, as a browser does. `closeSockets` closes it at the test end.
 *
 * @param path - The path of the request, for example `/tables/<address>`.
 * @returns The client side of the WebSocket. Throws when the Worker answers with no WebSocket.
 */
export const openSocket = async (path: string): Promise<ClientSocket> => {
  const response = await exports.default.fetch(`https://backend.test${path}`, { headers: { Upgrade: 'websocket' } });
  const socket = response.webSocket;
  if (socket === null) {
    throw new Error(`No WebSocket from ${path}: status ${response.status}, ${await response.text()}`);
  }

  const received: unknown[] = [];
  const waiting: ((message: unknown) => void)[] = [];
  socket.addEventListener('message', ({ data }) => {
    const message: unknown = JSON.parse(String(data));
    const resolve = waiting.shift();
    if (resolve === undefined) {
      received.push(message);
    } else {
      resolve(message);
    }
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.addEventListener('close', ({ code, reason }) => resolve({ code, reason }));
  });
  socket.accept();
  const client: ClientSocket = {
    next: () =>
      received.length > 0 ? Promise.resolve(received.shift()) : new Promise((resolve) => waiting.push(resolve)),
    closed,
    close: () => socket.close(1000, 'test end'),
    send: (message) => socket.send(JSON.stringify(message)),
    drain: () => received.splice(0),
    isOpen: () => socket.readyState === WebSocket.OPEN
  };
  openSockets.push(client);

  return client;
};

/**
 * Sends an activity report, as the console page does.
 *
 * @param socket - The client side of the WebSocket.
 * @param state - The state to report.
 */
export const reportActivity = (socket: ClientSocket, state: ActivityState): void => {
  socket.send({ kind: 'activity', state } satisfies ActivityReport);
};

// The number of WebSockets of a Durable Object whose attachment holds the reported state `state`.
const recordedCount = (stub: DurableObjectStub, state: ActivityState): Promise<number> =>
  runInDurableObject(stub, (_, ctx) => ctx.getWebSockets().filter((socket) => activityOf(socket.deserializeAttachment())?.state === state).length);

// A table that is not ready has no table object. A read of its stub would make one.
const hasTableObject = async (table: Address): Promise<boolean> => {
  const id = env.TABLES.idFromName(table.toRawString());

  return (await listDurableObjectIds(env.TABLES)).some((other) => other.equals(id));
};

/**
 * Sends an activity report on a WebSocket of a Durable Object, and waits until the object records it
 * in the attachment of a WebSocket, or until the WebSocket closes. So a later advance of the fake clock
 * cannot come before the object handles the report. The socket must hold a different state. A
 * WebSocket that the server already closed gets no report and no wait.
 *
 * @param stub - The stub of the Durable Object of the WebSocket.
 * @param socket - The client side of the WebSocket.
 * @param state - The state to report.
 */
export const reportObjectActivity = async (stub: DurableObjectStub, socket: ClientSocket, state: ActivityState): Promise<void> => {
  const before = await recordedCount(stub, state);
  if (!socket.isOpen()) {
    return;
  }

  reportActivity(socket, state);
  await until(async () => !socket.isOpen() || (await recordedCount(stub, state)) > before);
};

/**
 * Sends an activity report on a table WebSocket, and waits until the table object records it (see
 * `reportObjectActivity`). A WebSocket that the server already closed, for example with 4000 or 4001,
 * gets no report and no wait.
 *
 * @param table - The address of the table.
 * @param socket - The client side of the table WebSocket.
 * @param state - The state to report.
 */
export const reportTableActivity = async (table: Address, socket: ClientSocket, state: ActivityState): Promise<void> => {
  if (!(await hasTableObject(table))) {
    if (socket.isOpen()) {
      reportActivity(socket, state);
    }

    return;
  }

  await reportObjectActivity(exports.TableObject.getByName(table.toRawString()), socket, state);
};

/** What a helper does about the activity report: it sends this state, or it sends nothing. */
export interface ActivityOption {
  readonly activity?: ActivityState | 'none';
}

/**
 * Opens the WebSocket of a table, with its address in the user-friendly form. The helper sends an
 * activity report at once after the open, so the table keeps its reads after the grace. It waits
 * until the table object records the report (see `reportTableActivity`).
 *
 * @param table - The address of the table.
 * @param options - `activity` sets the state to report (default `'active'`). `'none'` sends nothing.
 */
export const openTableSocket = async (table: Address, options: ActivityOption = {}): Promise<ClientSocket> => {
  const socket = await openSocket(`/tables/${table.toString()}`);
  const { activity = 'active' } = options;
  if (activity !== 'none') {
    await reportTableActivity(table, socket, activity);
  }

  return socket;
};

/** Closes each WebSocket that the test opened. */
export const closeSockets = (): void => {
  openSockets.splice(0).forEach((socket) => socket.close());
};
