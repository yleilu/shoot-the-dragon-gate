import { Address } from '@ton/core';
import { exports } from 'cloudflare:workers';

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
    drain: () => received.splice(0)
  };
  openSockets.push(client);

  return client;
};

/** Opens the WebSocket of a table, with its address in the user-friendly form. */
export const openTableSocket = (table: Address): Promise<ClientSocket> => openSocket(`/tables/${table.toString()}`);

/** Closes each WebSocket that the test opened. */
export const closeSockets = (): void => {
  openSockets.splice(0).forEach((socket) => socket.close());
};
