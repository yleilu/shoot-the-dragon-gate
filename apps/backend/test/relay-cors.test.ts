// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { reset } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useFakeTonApi } from './fake-ton-api';
import { signedBocOf } from './player-wallet';
import { join, LOBBY, PLAYER, setRelayChain } from './relay-fixtures';

const CONSOLE_ORIGIN = 'https://shoot-the-dragon-gate.example.workers.dev';
const RELAY_URL = 'https://backend.test/relay';

const postRelay = (body: string): Promise<Response> =>
  exports.default.fetch(RELAY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: CONSOLE_ORIGIN },
    body
  });

// A browser at another origin sends a preflight before it POSTs JSON, and it reads the answer only with an
// `Access-Control-Allow-Origin` header. No credentials: the header is `*`.
describe('relay CORS', () => {
  beforeEach(async () => {
    await reset();
    setRelayChain(useFakeTonApi());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('architecture#1 a preflight of the relay gets 204 with the allowed origin, method, header and max age', async () => {
    const response = await exports.default.fetch(RELAY_URL, {
      method: 'OPTIONS',
      headers: {
        Origin: CONSOLE_ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type'
      }
    });

    expect(response.status).toBe(204);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400'
    });
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  test('architecture#1 each relay answer, error answers included, carries the allowed origin', async () => {
    const refused = await postRelay('{}');
    const notJson = await postRelay('not json');

    expect([refused.status, notJson.status]).toEqual([400, 400]);
    expect(refused.headers.get('access-control-allow-origin')).toBe('*');
    expect(notJson.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('architecture#1 a relay answer of a BOC that does not parse carries the allowed origin', async () => {
    const response = await postRelay(JSON.stringify({ boc: 'not a boc' }));

    expect(response.status).toBe(400);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('architecture#1 the answer of a sent BOC carries the allowed origin', async () => {
    const response = await postRelay(JSON.stringify({ boc: signedBocOf(PLAYER, [join(LOBBY)]) }));

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('architecture#4 a request to a path other than the relay gets no CORS header', async () => {
    const response = await exports.default.fetch('https://backend.test/nothing', { headers: { Origin: CONSOLE_ORIGIN } });

    expect(response.status).toBe(404);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});
