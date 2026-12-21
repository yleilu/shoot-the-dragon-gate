import { readFileSync } from 'node:fs';
import { Cell, loadMessage } from '@ton/core';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import type { ConsoleMessage, HelloMessage, RelayResponse, StateMessage } from '@stdg/backend-api';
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
}

export interface FakeBackendScript {
  /** The backend version of the hello of the console channel. The default is the version of the console. */
  readonly version?: string;
  /** The console messages after the console hello, from the raw addresses of that hello. */
  readonly console: (addresses: readonly string[]) => readonly ConsoleMessage[];
  /** The table WebSockets, by raw table address. */
  readonly tables?: Readonly<Record<string, FakeTableScript>>;
  /**
   * The answer of the relay: `'accept'` (the default), `{ refuse: <reason> }` with the status 400, or
   * `'unreachable'`, which aborts the request as a network failure.
   */
  readonly relay?: 'accept' | { readonly refuse: string } | 'unreachable';
}

export interface FakeBackend {
  /** Each BOC that the relay got. */
  readonly relayed: readonly string[];
  /** The addresses of the last console hello. */
  readonly addresses: () => readonly string[];
  /** The number of opens of the WebSocket of a table. */
  readonly tableOpens: (table: string) => number;
}

const helloOf = (version: string | undefined): string => {
  const hello: HelloMessage = { kind: 'hello', version: version ?? CLIENT_VERSION };

  return JSON.stringify(hello);
};

const TABLE_PATH = /\/tables\/([^/?]+)$/;

/**
 * Installs a fake backend in the page: `page.routeWebSocket` for `/console` and `/tables/*`, and
 * `page.route` for `/relay`. The page reaches no backend and no network.
 *
 * @param page - The page, before it opens the console.
 * @param script - The messages of each WebSocket.
 */
export const installFakeBackend = async (page: Page, script: FakeBackendScript): Promise<FakeBackend> => {
  const relayed: string[] = [];
  let addresses: readonly string[] = [];
  const opens = new Map<string, number>();

  await page.routeWebSocket('**/console', (socket: WebSocketRoute) => {
    socket.send(helloOf(script.version));
    socket.onMessage((message) => {
      const hello: unknown = JSON.parse(String(message));
      if (typeof hello === 'object' && hello !== null && 'addresses' in hello && Array.isArray(hello.addresses)) {
        addresses = hello.addresses.map(String);
        script.console(addresses).forEach((consoleMessage) => socket.send(JSON.stringify(consoleMessage)));
      }
    });
  });
  await page.routeWebSocket(TABLE_PATH, (socket: WebSocketRoute) => {
    const match = TABLE_PATH.exec(new URL(socket.url()).pathname);
    const table = match === null || match[1] === undefined ? '' : decodeURIComponent(match[1]);
    opens.set(table, (opens.get(table) ?? 0) + 1);
    const tableScript = script.tables === undefined ? undefined : script.tables[table];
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
    const { relay = 'accept' } = script;
    if (relay === 'unreachable') {
      await route.abort('failed');

      return;
    }
    const response: RelayResponse = relay === 'accept' ? { ok: true, hash: '00' } : { ok: false, error: relay.refuse };
    await route.fulfill({ status: response.ok ? 200 : 400, json: response });
  });

  return { relayed, addresses: () => addresses, tableOpens: (table) => opens.get(table) ?? 0 };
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
