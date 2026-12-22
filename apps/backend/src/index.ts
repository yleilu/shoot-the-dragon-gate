// The first import: it sets `globalThis.window` before a TON library loads.
import './window';
import { Address } from '@ton/core';
import type { HelloMessage, RelayResponse, StateMessage } from '@stdg/backend-api';
import { CONSOLE_OBJECT_NAME } from './console-object';
import { LobbyTableCache } from './lobby-tables';
import { isNotReady, readFeePrices, readTableVersion } from './reads';
import { relayBoc } from './relay';
import { READ_FAILED_CLOSE } from './table-object';
import { TonApiError, tonApiOf } from './ton-api';
import type { ConsoleObject } from './console-object';
import type { RelayDeps } from './relay';
import type { TableObject } from './table-object';
import type { TonApi } from './ton-api';
import { BACKEND_VERSION } from './version';

export { ConsoleObject } from './console-object';
export { TableObject } from './table-object';
export { WalletObject } from './wallet-object';

/** The close code and reason of a table WebSocket to a table that is not ready. */
const NOT_READY_CLOSE = { code: 4000, reason: 'notReady' } as const;
const HELLO: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
const TABLE_PATH = /^\/tables\/([^/]+)$/;
const RELAY_PATH = '/relay';

// The caches of the relay live as long as the isolate. A new isolate checks each target and each
// wallet again, with the same result.
let relayCaches: Pick<RelayDeps, 'lobbyTables' | 'v5r1Wallets' | 'jettonWallets'> | null = null;

const rawAddressOf = (text: string): string | null => {
  try {
    return Address.parse(decodeURIComponent(text)).toRawString();
  } catch {
    return null;
  }
};

// Accepts a WebSocket in the Worker, sends the hello message and each message, and closes it.
const closedSocket = (messages: readonly unknown[], close: { readonly code: number; readonly reason: string }): Response => {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  [HELLO, ...messages].forEach((message) => server.send(JSON.stringify(message)));
  server.close(close.code, close.reason);

  return new Response(null, { status: 101, webSocket: client });
};

// Accepts the WebSocket in the Worker for a table that is not ready, sends the hello message and one
// notReady state, and closes it. No table object exists for the table (versioning.md, *Checks of the
// backend*, step 2).
const notReadySocket = async (api: TonApi): Promise<Response> => {
  const [blockTime, feePrices] = await Promise.all([api.getBlockTime(), readFeePrices(api)]);
  const state: StateMessage = {
    kind: 'state',
    table: null,
    tableStatus: 'notReady',
    config: null,
    version: null,
    blockTime,
    feePrices,
    events: [],
    refused: [],
    maintainer: { lastTimeout: null, timeoutFailing: null },
    prediction: null,
    removedPredictions: []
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

// The generated type of a binding to a class of this Worker is `DurableObjectNamespace<undefined>`, so
// the class type comes from this cast.
const consoleOf = (env: Env): DurableObjectStub<ConsoleObject> =>
  (env.CONSOLE as unknown as DurableObjectNamespace<ConsoleObject>).getByName(CONSOLE_OBJECT_NAME);

const relayDepsOf = (env: Env): RelayDeps => {
  const lobby = Address.parse(env.LOBBY_ADDRESS);
  if (relayCaches === null) {
    relayCaches = { lobbyTables: new LobbyTableCache(lobby), v5r1Wallets: new Set(), jettonWallets: new Map() };
  }

  return {
    ...relayCaches,
    api: tonApiOf(env),
    lobby,
    jettonMaster: Address.parse(env.JETTON_MASTER_ADDRESS),
    // The console object knows each open table of the lobby with no TON request (architecture.md, *Player message relay*).
    knownOpenTables: { has: (address) => consoleOf(env).isKnownOpenTable(address) },
    // The generated type of a binding to a class of this Worker is `DurableObjectNamespace<undefined>`,
    // so the class type comes from this cast.
    tables: env.TABLES as unknown as DurableObjectNamespace<TableObject>
  };
};

// The console runs at another origin than the backend, so the browser reads a relay answer only with this
// header. The relay takes no cookie and no credential, so the origin is `*`. A WebSocket route needs no
// header: a WebSocket handshake is not subject to CORS.
const RELAY_CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
const PREFLIGHT_MAX_AGE_S = 86_400;

const relayPreflight = (): Response =>
  new Response(null, {
    status: 204,
    headers: {
      ...RELAY_CORS_HEADERS,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': String(PREFLIGHT_MAX_AGE_S)
    }
  });

const relayAnswer = (response: RelayResponse, status: number): Response =>
  Response.json(response, { status, headers: RELAY_CORS_HEADERS });

// The player message relay (architecture.md, *Player message relay*). A refused BOC gets 400, and a
// failed request to the TON HTTP API gets 502. In each case the browser gets the error.
const relay = async (request: Request, env: Env): Promise<Response> => {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== 'object' || body === null || !('boc' in body) || typeof body.boc !== 'string') {
    return relayAnswer({ ok: false, error: 'expected a JSON body with a base64 BOC' }, 400);
  }

  try {
    const response = await relayBoc({ boc: body.boc }, relayDepsOf(env));

    return relayAnswer(response, response.ok ? 200 : 400);
  } catch (error) {
    console.error('The relay failed: %o', error);

    return error instanceof TonApiError
      ? relayAnswer({ ok: false, error: 'the TON HTTP API failed' }, 502)
      : relayAnswer({ ok: false, error: 'the relay failed' }, 500);
  }
};

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS' && pathname === RELAY_PATH) {
      return relayPreflight();
    }
    if (request.method === 'POST' && pathname === RELAY_PATH) {
      return relay(request, env);
    }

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

    return consoleOf(env).fetch(request);
  }
} satisfies ExportedHandler<Env>;
