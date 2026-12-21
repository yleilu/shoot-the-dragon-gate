import type { Address, Cell } from '@ton/core';

/** The base URL of the toncenter API v3 on testnet. */
export const TONCENTER_TESTNET = 'https://testnet.toncenter.com/api/v3';
/**
 * The time from the answer of a request to the start of the next request, with no API key. Toncenter
 * allows 1 request per second with no key. The time counts from the answer, because a slow first request
 * (a new TLS connection) can reach the server just before the next request. Measured: a count from the
 * start of the request gave a 429 answer on the second request.
 */
export const FREE_INTERVAL_MS = 1_100;

const ERROR_TEXT_CHARS = 200;

export interface ToncenterInit {
  readonly method: 'GET' | 'POST';
  readonly headers: Record<string, string>;
  readonly body?: string;
}

/** The part of `fetch` that the client uses. */
export type ToncenterFetch = (
  url: string,
  init: ToncenterInit,
) => Promise<{ readonly ok: boolean; readonly status: number; readonly json: () => Promise<unknown>; readonly text: () => Promise<string> }>;

export interface Clock {
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
}

/** The state of a wallet on chain. A wallet with no seqno is not active. */
export interface WalletState {
  readonly balance: bigint;
  readonly seqno: number;
  readonly active: boolean;
}

export interface Toncenter {
  readonly walletState: (address: Address) => Promise<WalletState>;
  readonly sendBoc: (boc: Cell) => Promise<void>;
}

interface WalletInformation {
  readonly balance?: string;
  readonly seqno?: number;
  readonly status?: string;
}

/**
 * A toncenter testnet v3 client. With no API key, it keeps 1 request per second or less: a request
 * starts at least `FREE_INTERVAL_MS` after the answer of the previous request.
 *
 * @param options - The fetch, the clock and the optional API key.
 */
export const createToncenter = ({ fetch, clock, apiKey }: { readonly fetch: ToncenterFetch; readonly clock: Clock; readonly apiKey?: string }): Toncenter => {
  const interval = apiKey === undefined ? FREE_INTERVAL_MS : 0;
  let last = Number.NEGATIVE_INFINITY;
  const request = async (path: string, body?: unknown): Promise<unknown> => {
    const due = last + interval - clock.now();
    if (due > 0) {
      await clock.wait(due);
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(apiKey === undefined ? {} : { 'X-API-Key': apiKey }) };
    const init: ToncenterInit = body === undefined ? { method: 'GET', headers } : { method: 'POST', headers, body: JSON.stringify(body) };
    const response = await fetch(`${TONCENTER_TESTNET}${path}`, init);
    if (!response.ok) {
      // The body of an error can be HTML, for example from a gateway. So it is read as text.
      const text = await response.text();
      last = clock.now();
      throw new Error(`toncenter ${path.split('?')[0]} answered ${response.status}: ${text.slice(0, ERROR_TEXT_CHARS)}`);
    }
    const json = await response.json();
    last = clock.now();

    return json;
  };

  return {
    walletState: async (address) => {
      const info = (await request(`/walletInformation?address=${encodeURIComponent(address.toRawString())}&use_v2=false`)) as WalletInformation;
      const active = info.status === 'active' && typeof info.seqno === 'number';

      return { balance: BigInt(info.balance ?? '0'), seqno: active ? (info.seqno ?? 0) : 0, active };
    },
    sendBoc: async (boc) => {
      await request('/message', { boc: boc.toBoc().toString('base64') });
    },
  };
};
