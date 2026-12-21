import type { Cell } from '@ton/core';
import type { RelayRequest, RelayResponse } from '@stdg/backend-api';

/** The HTTP source of the relay. A test passes a fake. The default is the `fetch` of the browser. */
export type Fetch = (url: string, init: { readonly method: 'POST'; readonly headers: Record<string, string>; readonly body: string }) => Promise<{
  readonly json: () => Promise<unknown>;
}>;

/** Sends one signed BOC to the relay and gives its answer, or `'unreachable'` when the request failed. */
export type Relay = (boc: Cell) => Promise<RelayResponse | 'unreachable'>;

const isRelayResponse = (value: unknown): value is RelayResponse =>
  typeof value === 'object' &&
  value !== null &&
  'ok' in value &&
  ((value.ok === true && 'hash' in value && typeof value.hash === 'string') ||
    (value.ok === false && 'error' in value && typeof value.error === 'string'));

/**
 * Creates the client of the player message relay of the backend (`architecture.md`, *Player message
 * relay*): a POST of the BOC as base64 to `/relay`. The relay answers a refused BOC with
 * `{ ok: false, error }`. A request that fails gives `'unreachable'`. An answer of an unknown shape
 * gives a refusal with that reason.
 *
 * @param backendUrl - The URL of the backend.
 * @param send - The HTTP source.
 */
export const createRelay =
  (backendUrl: string, send: Fetch): Relay =>
  async (boc) => {
    const request: RelayRequest = { boc: boc.toBoc().toString('base64') };
    let answer: unknown;
    try {
      const response = await send(new URL('/relay', backendUrl).toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      answer = await response.json().catch(() => null);
    } catch (error) {
      console.error('The relay request failed: %o', error);

      return 'unreachable';
    }

    return isRelayResponse(answer) ? answer : { ok: false, error: 'the relay gave an answer of an unknown shape' };
  };
