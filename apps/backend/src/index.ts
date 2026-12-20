// The first import: it sets `globalThis.window` before a TON library loads.
import './window';
import { Address } from '@ton/core';
import type { HelloMessage, StateMessage } from '@stdg/backend-api';
import { isNotReady, readFeePrices, readTableVersion } from './reads';
import { tonApiOf } from './ton-api';
import type { TonApi } from './ton-api';
import { BACKEND_VERSION } from './version';

export { ConsoleObject } from './console-object';
export { TableObject } from './table-object';
export { WalletObject } from './wallet-object';

/** The close code and reason of a table WebSocket to a table that is not ready. */
const NOT_READY_CLOSE = { code: 4000, reason: 'notReady' } as const;
/** The close code and reason of a table WebSocket when the Worker cannot read the table, for example after a 429. */
const READ_FAILED_CLOSE = { code: 4001, reason: 'readFailed' } as const;
const HELLO: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
const CONSOLE_OBJECT_NAME = 'console';
const TABLE_PATH = /^\/tables\/([^/]+)$/;

const rawAddressOf = (text: string): string | null => {
  try {
    return Address.parse(decodeURIComponent(text)).toRawString();
  } catch {
    return null;
  }
};

// Accepts the WebSocket in the Worker for a table that is not ready, sends the hello message and one
// notReady state, and closes it. No table object exists for the table (versioning.md, *Checks of the
// backend*, step 2).
// Accepts a WebSocket in the Worker, sends the hello message and each message, and closes it.
const closedSocket = (messages: readonly unknown[], close: { readonly code: number; readonly reason: string }): Response => {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  [HELLO, ...messages].forEach((message) => server.send(JSON.stringify(message)));
  server.close(close.code, close.reason);

  return new Response(null, { status: 101, webSocket: client });
};

const notReadySocket = async (api: TonApi): Promise<Response> => {
  const [blockTime, feePrices] = await Promise.all([api.getBlockTime(), readFeePrices(api)]);
  const state: StateMessage = {
    kind: 'state',
    table: null,
    tableStatus: 'notReady',
    blockTime,
    feePrices,
    maintainer: { lastTimeout: null, timeoutFailing: null }
  };

  return closedSocket([state], NOT_READY_CLOSE);
};

const tableSocket = async (request: Request, env: Env, addressText: string): Promise<Response> => {
  const address = rawAddressOf(addressText);
  if (address === null) {
    return new Response('Expected a table address', { status: 400 });
  }

  const api = tonApiOf(env);
  try {
    if (isNotReady(await readTableVersion(api, address))) {
      return await notReadySocket(api);
    }
  } catch (error) {
    console.error('The Worker could not read table %s: %o', address, error);

    return closedSocket([], READ_FAILED_CLOSE);
  }

  return env.TABLES.getByName(address).fetch(request);
};

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const tableMatch = TABLE_PATH.exec(pathname);
    const isTable = request.method === 'GET' && tableMatch !== null;
    const isConsole = request.method === 'GET' && pathname === '/console';
    if (!isTable && !isConsole) {
      return new Response('Not found', { status: 404 });
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    if (tableMatch !== null) {
      return tableSocket(request, env, tableMatch[1] ?? '');
    }

    return env.CONSOLE.getByName(CONSOLE_OBJECT_NAME).fetch(request);
  }
} satisfies ExportedHandler<Env>;
