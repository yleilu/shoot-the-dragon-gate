// The first import: it sets `globalThis.window` before a TON library loads.
import './window';
import { Address } from '@ton/core';
import type { HelloMessage, StateMessage } from '@stdg/backend-api';
import { isNotReady, readFeePrices, readTableVersion } from './reads';
import { TonApi } from './ton-api';
import { BACKEND_VERSION } from './version';

export { ConsoleObject } from './console-object';
export { TableObject } from './table-object';
export { WalletObject } from './wallet-object';

/** The close code and reason of a table WebSocket to a table that is not ready. */
const NOT_READY_CLOSE = { code: 4000, reason: 'notReady' } as const;
const CONSOLE_OBJECT_NAME = 'console';
const TABLE_PATH = /^\/tables\/([^/]+)$/;

const tonApiOf = (env: Env): TonApi =>
  new TonApi({ baseUrl: env.TON_API_URL, apiKey: env.TONCENTER_API_KEY, fetch: (...args) => fetch(...args) });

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
const notReadySocket = async (api: TonApi): Promise<Response> => {
  const [blockTime, feePrices] = await Promise.all([api.getBlockTime(), readFeePrices(api)]);
  const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
  const state: StateMessage = {
    kind: 'state',
    table: null,
    tableStatus: 'notReady',
    blockTime,
    feePrices,
    maintainer: { lastTimeout: null, timeoutFailing: null }
  };
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  server.send(JSON.stringify(hello));
  server.send(JSON.stringify(state));
  server.close(NOT_READY_CLOSE.code, NOT_READY_CLOSE.reason);

  return new Response(null, { status: 101, webSocket: client });
};

const tableSocket = async (request: Request, env: Env, addressText: string): Promise<Response> => {
  const address = rawAddressOf(addressText);
  if (address === null) {
    return new Response('Expected a table address', { status: 400 });
  }

  const api = tonApiOf(env);
  if (isNotReady(await readTableVersion(api, address))) {
    return notReadySocket(api);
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
