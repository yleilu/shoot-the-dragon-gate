import { readFileSync } from 'node:fs';
import { Cell, loadMessage } from '@ton/core';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import type { ActivityReport, ConsoleMessage, HelloMessage, RelayResponse, StateMessage } from '@stdg/backend-api';
import { START_TIME } from './console';

const ONE_SECOND_MS = 1000;

/** The version of the console build, from the root `version.json`. */
export const CLIENT_VERSION: string = (
  JSON.parse(readFileSync(new URL('../../../../version.json', import.meta.url), 'utf8')) as { version: string }
).version;

/** The script of one table WebSocket: the messages after the hello, and an optional close. */
export interface FakeTableScript {
  /** The backend version of the hello. The default is the version of the console. */
  readonly version?: string;
  readonly states: readonly StateMessage[];
  /** Closes each WebSocket of the table after its states, as the backend does for a table that is not ready. */
  readonly close?: { readonly code: number; readonly reason: string };
  /** The script of each later WebSocket of the table. The default is this script again. */
  readonly reopen?: FakeTableScript;
}

export interface FakeBackendScript {
  /** The backend version of the hello of the console channel. The default is the version of the console. */
  readonly version?: string;
  /** The console messages after the console hello, from the raw addresses of that hello. */
  readonly console: (addresses: readonly string[]) => readonly ConsoleMessage[];
  /** The table WebSockets, by raw table address. */
  readonly tables?: Readonly<Record<string, FakeTableScript>>;
  /**
   * The answer of the relay: `'accept'` (the default), `{ refuse: <reason> }` with the status 400,
   * `'unreachable'`, which aborts the request as a network failure, or `'hang'`, which never answers.
   */
  readonly relay?: RelayMode;
}

/**
 * The answer of the fake relay. An accepted message gets the index of its request as a hash of two
 * hex digits: `00` for the first request, `01` for the second. `'hang'` never answers the request.
 */
export type RelayMode = 'accept' | { readonly refuse: string } | 'unreachable' | 'hang';

export type ActivityState = ActivityReport['state'];

export interface FakeBackend {
  /** Each BOC that the relay got. */
  readonly relayed: readonly string[];
  /** The hash of each message that the relay accepted, in the order of the requests. */
  readonly hashes: readonly string[];
  /** The addresses of the last console hello. */
  readonly addresses: () => readonly string[];
  /** The number of opens of the WebSocket of a table. */
  readonly tableOpens: (table: string) => number;
  /** Sends a state message on the open WebSocket of a table. */
  readonly sendState: (table: string, message: StateMessage) => void;
  /** Sends a console message on the open console channel. */
  readonly sendConsole: (message: ConsoleMessage) => void;
  /** Closes the open WebSocket of a table with `code`, as a dropped connection. */
  readonly closeTable: (table: string, code: number) => Promise<void>;
  /** Closes the open console channel with `code`, as a dropped connection. */
  readonly closeConsole: (code: number) => Promise<void>;
  /** Changes the answer of the relay for the next requests. */
  readonly setRelay: (mode: RelayMode) => void;
  /** Each activity report that the fake backend got on a channel, in order: `'console'` or a raw table address. */
  readonly activity: (channel: 'console' | string) => readonly ActivityState[];
  /** The `kind` of each message that the fake backend got on the console channel, in order. */
  readonly consoleKinds: () => readonly string[];
}

const helloOf = (version: string | undefined): string => {
  const hello: HelloMessage = { kind: 'hello', version: version ?? CLIENT_VERSION };

  return JSON.stringify(hello);
};

const TABLE_PATH = /\/tables\/([^/?]+)$/;

/** The parsed message of the browser, or `null` when it has no `kind`. */
const browserMessage = (message: string | Buffer): { readonly kind: string; readonly [field: string]: unknown } | null => {
  const parsed: unknown = JSON.parse(String(message));

  return typeof parsed === 'object' && parsed !== null && 'kind' in parsed ? { ...parsed, kind: String(parsed.kind) } : null;
};

const isActivityState = (state: unknown): state is ActivityState => state === 'active' || state === 'idle';

/**
 * Installs a fake backend in the page: `page.routeWebSocket` for `/console` and `/tables/*`, and
 * `page.route` for `/relay`. The page reaches no backend and no network.
 *
 * @param page - The page, before it opens the console.
 * @param script - The messages of each WebSocket.
 */
export const installFakeBackend = async (page: Page, script: FakeBackendScript): Promise<FakeBackend> => {
  const relayed: string[] = [];
  const hashes: string[] = [];
  let addresses: readonly string[] = [];
  const opens = new Map<string, number>();
  const tableSockets = new Map<string, WebSocketRoute>();
  let consoleSocket: WebSocketRoute | null = null;
  let relay: RelayMode = script.relay ?? 'accept';
  const reports = new Map<string, ActivityState[]>();
  const consoleKinds: string[] = [];
  const record = (channel: string, message: { readonly kind: string; readonly state?: unknown } | null): void => {
    if (message?.kind === 'activity' && isActivityState(message.state)) {
      reports.set(channel, [...(reports.get(channel) ?? []), message.state]);
    }
  };

  await page.routeWebSocket('**/console', (socket: WebSocketRoute) => {
    consoleSocket = socket;
    socket.send(helloOf(script.version));
    socket.onMessage((message) => {
      const received = browserMessage(message);
      if (received !== null) {
        consoleKinds.push(received.kind);
      }
      record('console', received);
      if (received !== null && Array.isArray(received.addresses)) {
        addresses = received.addresses.map(String);
        script.console(addresses).forEach((consoleMessage) => socket.send(JSON.stringify(consoleMessage)));
      }
    });
  });
  await page.routeWebSocket(TABLE_PATH, (socket: WebSocketRoute) => {
    const match = TABLE_PATH.exec(new URL(socket.url()).pathname);
    const table = match === null || match[1] === undefined ? '' : decodeURIComponent(match[1]);
    const count = (opens.get(table) ?? 0) + 1;
    opens.set(table, count);
    tableSockets.set(table, socket);
    socket.onMessage((message) => record(table, browserMessage(message)));
    const first = script.tables === undefined ? undefined : script.tables[table];
    const tableScript = first === undefined || count === 1 || first.reopen === undefined ? first : first.reopen;
    if (tableScript === undefined) {
      return;
    }
    socket.send(helloOf(tableScript.version));
    tableScript.states.forEach((state) => socket.send(JSON.stringify(state)));
    if (tableScript.close !== undefined) {
      void socket.close(tableScript.close);
    }
  });
  await page.route('**/relay', async (route) => {
    const body: unknown = route.request().postDataJSON();
    relayed.push(typeof body === 'object' && body !== null && 'boc' in body ? String(body.boc) : '');
    if (relay === 'hang') {
      return;
    }
    if (relay === 'unreachable') {
      await route.abort('failed');

      return;
    }
    const hash = (relayed.length - 1).toString(16).padStart(2, '0');
    const response: RelayResponse = relay === 'accept' ? { ok: true, hash } : { ok: false, error: relay.refuse };
    if (response.ok) {
      hashes.push(hash);
    }
    await route.fulfill({ status: response.ok ? 200 : 400, json: response });
  });

  return {
    relayed,
    hashes,
    addresses: () => addresses,
    tableOpens: (table) => opens.get(table) ?? 0,
    sendState: (table, message) => {
      const socket = tableSockets.get(table);
      if (socket === undefined) {
        throw new Error(`The console opened no WebSocket of the table ${table}`);
      }
      socket.send(JSON.stringify(message));
    },
    sendConsole: (message) => {
      if (consoleSocket === null) {
        throw new Error('The console opened no console channel');
      }
      consoleSocket.send(JSON.stringify(message));
    },
    closeTable: async (table, code) => {
      const socket = tableSockets.get(table);
      if (socket === undefined) {
        throw new Error(`The console opened no WebSocket of the table ${table}`);
      }
      await socket.close({ code, reason: 'dropped' });
    },
    closeConsole: async (code) => {
      if (consoleSocket === null) {
        throw new Error('The console opened no console channel');
      }
      await consoleSocket.close({ code, reason: 'dropped' });
    },
    setRelay: (mode) => {
      relay = mode;
    },
    activity: (channel) => reports.get(channel) ?? [],
    consoleKinds: () => consoleKinds,
  };
};

/**
 * Installs the fake clock at `START_TIME`, paused, and opens the console in testnet mode. The fake
 * time moves only through `tick`. Install the fake backend first.
 */
export const openTestnetConsole = async (page: Page): Promise<void> => {
  await page.clock.install({ time: new Date(START_TIME.getTime() - ONE_SECOND_MS) });
  await page.clock.pauseAt(START_TIME);
  await page.goto('/?mode=testnet');
  await expect(page.getByTestId('status-bar')).toBeVisible();
};

/** The seqno of a relayed BOC: an external message with a signed request of wallet v5r1. */
export const seqnoOf = (boc: string): number => {
  const body = loadMessage(Cell.fromBase64(boc).beginParse()).body.beginParse();
  // The opcode, the wallet id and the expiry time come before the seqno.
  body.skip(96);

  return body.loadUint(32);
};
