import { describe, expect, test } from 'bun:test';
import { Address, Cell } from '@ton/core';

import { createToncenter, FREE_INTERVAL_MS, TONCENTER_TESTNET } from './testnet-sweep-toncenter';
import type { ToncenterFetch } from './testnet-sweep-toncenter';

const ADDRESS = new Address(0, Buffer.alloc(32, 1));

interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
  readonly at: number;
}

// A fake toncenter on a fake clock. `wait` moves the clock. Each request takes `latency` ms.
const LATENCY_MS = 1_400;
const fakeToncenter = (answer: (url: string) => unknown, latency = 0) => {
  let now = 0;
  const calls: Call[] = [];
  const fetch: ToncenterFetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body, at: now });
    now += latency;

    return { ok: true, status: 200, json: async () => answer(url), text: async () => JSON.stringify(answer(url)) };
  };
  const clock = {
    now: () => now,
    wait: async (ms: number) => {
      now += ms;
    },
  };

  return { calls, fetch, clock };
};

const ACTIVE = { balance: '3426044152', wallet_type: 'wallet v5 r1', seqno: 820, status: 'active' };

describe('testnet sweep toncenter', () => {
  test('walletState reads the balance, the seqno and the status of walletInformation', async () => {
    const { calls, fetch, clock } = fakeToncenter(() => ACTIVE);
    const toncenter = createToncenter({ fetch, clock });

    expect(await toncenter.walletState(ADDRESS)).toEqual({ balance: 3426044152n, seqno: 820, active: true });
    expect(calls[0]?.url).toBe(`${TONCENTER_TESTNET}/walletInformation?address=${encodeURIComponent(ADDRESS.toRawString())}&use_v2=false`);
  });

  test('walletState gives an account with no seqno as not active', async () => {
    const { fetch, clock } = fakeToncenter(() => ({ balance: '0', status: 'uninit' }));

    expect(await createToncenter({ fetch, clock }).walletState(ADDRESS)).toEqual({ balance: 0n, seqno: 0, active: false });
  });

  test('sendBoc posts the base64 BOC to /message', async () => {
    const { calls, fetch, clock } = fakeToncenter(() => ({ message_hash: 'aa' }));
    const boc = new Cell();

    await createToncenter({ fetch, clock }).sendBoc(boc);

    expect(calls[0]).toMatchObject({ url: `${TONCENTER_TESTNET}/message`, method: 'POST', body: JSON.stringify({ boc: boc.toBoc().toString('base64') }) });
  });

  // A slow first request (a new TLS connection) must not let the second request reach the server too early.
  test('with no API key, a request starts at least 1 s after the answer of the previous request', async () => {
    const { calls, fetch, clock } = fakeToncenter(() => ACTIVE, LATENCY_MS);
    const toncenter = createToncenter({ fetch, clock });

    await toncenter.walletState(ADDRESS);
    await toncenter.walletState(ADDRESS);

    expect(FREE_INTERVAL_MS >= 1_000).toBe(true);
    expect((calls[1]?.at ?? 0) - (calls[0]?.at ?? 0) - LATENCY_MS >= FREE_INTERVAL_MS).toBe(true);
    expect(calls[0]?.headers['X-API-Key']).toBeUndefined();
  });

  test('with an API key, each request sends the key and does not wait', async () => {
    const { calls, fetch, clock } = fakeToncenter(() => ACTIVE);
    const toncenter = createToncenter({ fetch, clock, apiKey: 'test-key' });

    await toncenter.walletState(ADDRESS);
    await toncenter.walletState(ADDRESS);

    expect(calls.map(({ at, headers }) => [at, headers['X-API-Key']])).toEqual([
      [0, 'test-key'],
      [0, 'test-key'],
    ]);
  });

  test('a response that is not ok throws with the status', async () => {
    const fetch: ToncenterFetch = async () => ({ ok: false, status: 429, json: async () => ({ error: 'rate limit' }), text: async () => '{"error":"rate limit"}' });
    const clock = { now: () => 0, wait: async () => {} };

    await expect(createToncenter({ fetch, clock }).walletState(ADDRESS)).rejects.toThrow('429');
  });

  test('a response that is not ok and has an HTML body throws with the status, not a JSON parse error', async () => {
    const fetch: ToncenterFetch = async () => ({
      ok: false,
      status: 502,
      json: async () => JSON.parse('<html>Bad Gateway</html>'),
      text: async () => '<html>Bad Gateway</html>',
    });
    const clock = { now: () => 0, wait: async () => {} };

    await expect(createToncenter({ fetch, clock }).walletState(ADDRESS)).rejects.toThrow('502');
  });
});
