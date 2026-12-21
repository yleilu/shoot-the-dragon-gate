import { beginCell } from '@ton/core';
import type { FeePrices } from '@stdg/contracts-ts/src/fees';
import { http, HttpResponse } from 'msw';
import type { StackEntry } from '../src/ton-api';
import { network } from './network';

export const FAKE_API_KEY = 'test-key';
const V3 = 'https://toncenter.test/api/v3';
const V2 = 'https://toncenter.test/api/v2';

export interface FakeAccount {
  readonly status: 'active' | 'uninit' | 'frozen';
  readonly balance: bigint;
  /** The code cell as a base64 BOC. */
  readonly code: string | null;
  /** The data cell as a base64 BOC. */
  readonly data: string | null;
}

export interface FakeTransaction {
  readonly account: string;
  readonly hash: string;
  readonly lt: bigint;
  /** The block time of the transaction, in Unix milliseconds. */
  readonly nowMs: number;
  readonly inMessageHash: string | null;
  /** The sender and the body (a base64 BOC) of the inbound message, when the test sets them. */
  readonly inMessage?: { readonly source: string; readonly body: string };
  /**
   * The hash of the external message whose trace holds this transaction, when an internal message
   * started it. The trace of a message also holds the transaction whose inbound message has that hash.
   */
  readonly traceOf?: string;
  /** The exit code of a failed transaction. A transaction with no exit code succeeded. */
  readonly exitCode?: number;
  /** The body of each external out message (each event) as a base64 BOC. */
  readonly events?: readonly string[];
  /** Each internal out message: its raw destination and its body as a base64 BOC. */
  readonly outMessages?: readonly { readonly destination: string; readonly body: string }[];
}

/** One request to the fake: its path, the account address that it names or null, and the get method or null. */
export interface FakeRequest {
  readonly path: string;
  readonly address: string | null;
  readonly method: string | null;
}

/** The fee prices of the default sandbox config (`packages/contracts-ts/src/fee-prices.test.ts`). */
const DEFAULT_FEE_PRICES: FeePrices = {
  gas: { flatGasLimit: 100n, flatGasPrice: 6_667n, gasPrice: 4_369_067n },
  forward: { lumpPrice: 66_667n, bitPrice: 4_369_067n, cellPrice: 436_906_667n }
};

// Config parameters 21 and 25 as block.tlb writes them (GasLimitsPrices, MsgForwardPrices).
const gasParam = ({ gas }: FeePrices): string =>
  beginCell()
    .storeUint(0xd1, 8)
    .storeUint(gas.flatGasLimit, 64)
    .storeUint(gas.flatGasPrice, 64)
    .storeUint(0xde, 8)
    .storeUint(gas.gasPrice, 64)
    .storeUint(1_000_000, 64)
    .storeUint(70_000_000, 64)
    .storeUint(10_000, 64)
    .storeUint(10_000_000, 64)
    .storeUint(1_000_000_000, 64)
    .storeUint(1_000_000_000, 64)
    .endCell()
    .toBoc()
    .toString('base64');

const forwardParam = ({ forward }: FeePrices): string =>
  beginCell()
    .storeUint(0xea, 8)
    .storeUint(forward.lumpPrice, 64)
    .storeUint(forward.bitPrice, 64)
    .storeUint(forward.cellPrice, 64)
    .storeUint(98_304, 32)
    .storeUint(21_845, 16)
    .storeUint(21_845, 16)
    .endCell()
    .toBoc()
    .toString('base64');

const num = (value: bigint): StackEntry => ({ type: 'num', value: `0x${value.toString(16)}` });

// The key of a get method result: the method name, and the arguments when the result has them.
const methodKey = (method: string, args?: readonly StackEntry[]): string =>
  args === undefined ? method : `${method}(${JSON.stringify(args)})`;

const transactionJson = (transaction: FakeTransaction): Record<string, unknown> => ({
  account: transaction.account,
  hash: transaction.hash,
  lt: transaction.lt.toString(),
  now: Math.floor(transaction.nowMs / 1000),
  in_msg:
    transaction.inMessageHash === null
      ? null
      : {
          hash: transaction.inMessageHash,
          source: transaction.inMessage === undefined ? null : transaction.inMessage.source,
          message_content: { body: transaction.inMessage === undefined ? null : transaction.inMessage.body }
        },
  description: {
    aborted: transaction.exitCode !== undefined,
    compute_ph: { success: transaction.exitCode === undefined, exit_code: transaction.exitCode ?? 0 }
  },
  out_msgs: [
    ...(transaction.events ?? []).map((body) => ({ destination: null, body })),
    ...(transaction.outMessages ?? [])
  ].map(({ destination, body }, index) => ({
    created_lt: (transaction.lt + BigInt(index) + 1n).toString(),
    destination,
    message_content: { body }
  }))
});

/**
 * A fake toncenter for the backend tests. It holds the chain state that a test sets, and it counts
 * each request. Each request must carry the test API key.
 */
export class FakeTonApi {
  /** The block time of the last masterchain block, in Unix milliseconds. It does not follow the fake clock. */
  blockTimeMs = 1_766_300_000_000;
  feePrices: FeePrices = DEFAULT_FEE_PRICES;
  requestCount = 0;
  /** Each request with a test API key, in the order of the requests. */
  readonly requests: FakeRequest[] = [];
  readonly accounts = new Map<string, FakeAccount>();
  readonly transactions: FakeTransaction[] = [];
  /** The get methods of each address: address, then the method key (see `methodKey`), then the result stack. */
  readonly getMethods = new Map<string, Map<string, readonly StackEntry[]>>();
  readonly seqnos = new Map<string, number>();
  readonly jettonBalances = new Map<string, bigint>();
  /** Each BOC that the backend sent, in the order of the sends. */
  readonly sentBocs: string[] = [];
  /** When true, the send of a BOC answers 500 and keeps no BOC. */
  failSends = false;
  /** The addresses whose requests answer 500 while they are in the set. */
  readonly failingAddresses = new Set<string>();
  /** The paths whose requests answer 500 while they are in the set, for example `/api/v3/traces`. */
  readonly failingPaths = new Set<string>();
  /** When true, a get method of an address with no account answers 500, not the exit code 11. */
  failGetMethodsWithoutAccount = false;
  // The wallet seqno reads that wait for each other, and the count that releases them (see `releaseSeqnoReadsTogether`).
  private readonly heldSeqnoReads: (() => void)[] = [];
  private seqnoReadsToHold = 0;
  // The held paths: the next request to each path waits for its release (see `holdNextRequest`).
  private readonly holds = new Map<string, Promise<void>>();
  // The paths whose next request answers 500 (see `failNextRequest`).
  private readonly failures = new Set<string>();
  // The count of the next requests to each path that answer 429 (see `rateLimitNext`).
  private readonly rateLimits = new Map<string, number>();

  // The lt of the last transaction of an account, or 0.
  private lastLtOf(address: string): bigint {
    return this.transactions
      .filter((transaction) => transaction.account === address)
      .reduce((last, transaction) => (transaction.lt > last ? transaction.lt : last), 0n);
  }

  /**
   * Answers the next request to a path with the status 500.
   *
   * @param path - The path, for example `/api/v3/traces`.
   */
  failNextRequest(path: string): void {
    this.failures.add(path);
  }

  /**
   * Answers the next requests to a path with the status 429, as toncenter does above its rate limit.
   *
   * @param path - The path, for example `/api/v3/message`.
   * @param count - The count of requests that get 429.
   */
  rateLimitNext(path: string, count: number): void {
    this.rateLimits.set(path, count);
  }

  /**
   * Answers the next `count` calls of a get method with the status 429, for each address.
   *
   * @param method - The get method name, for example `get_config`.
   * @param count - The number of 429 answers.
   */
  rateLimitMethod(method: string, count: number): void {
    this.rateLimits.set(`method:${method}`, count);
  }

  /**
   * Holds the answer of the next request to a path until the test calls the returned function. The
   * answer holds the chain state at the time of the request.
   *
   * @param path - The path, for example `/api/v3/transactions`.
   */
  holdNextRequest(path: string): () => void {
    let release = (): void => {};
    this.holds.set(
      path,
      new Promise<void>((resolve) => {
        release = resolve;
      })
    );

    return release;
  }

  // Waits for the release of a hold of the path, when the path has one. Each hold serves one request.
  private async heldAnswer(path: string): Promise<void> {
    const hold = this.holds.get(path);
    this.holds.delete(path);
    if (hold !== undefined) {
      await hold;
    }
  }

  /**
   * Holds the next `count` wallet seqno reads, and answers all of them when the last one arrives. So
   * the readers get their answers at the same time.
   */
  releaseSeqnoReadsTogether(count: number): void {
    this.seqnoReadsToHold = count;
  }

  // Waits for the other held seqno reads. Resolves at once when no hold is set.
  private async seqnoReadTurn(): Promise<void> {
    if (this.seqnoReadsToHold === 0) {
      return;
    }

    const turn = new Promise<void>((resolve) => this.heldSeqnoReads.push(resolve));
    if (this.heldSeqnoReads.length === this.seqnoReadsToHold) {
      this.seqnoReadsToHold = 0;
      this.heldSeqnoReads.splice(0).forEach((resolve) => resolve());
    }

    await turn;
  }

  /**
   * Sets the result of one get method of an address. With `args`, the result serves only a call with
   * these arguments. Else it serves each call of the method that has no result for its own arguments.
   */
  setGetMethod(address: string, method: string, stack: readonly StackEntry[], args?: readonly StackEntry[]): void {
    const methods = this.getMethods.get(address) ?? new Map<string, readonly StackEntry[]>();
    methods.set(methodKey(method, args), stack);
    this.getMethods.set(address, methods);
  }

  /** Sets the result of `get_version()` of a table. */
  setTableVersion(address: string, [major, minor, patch]: readonly [number, number, number]): void {
    this.setGetMethod(address, 'get_version', [num(BigInt(major)), num(BigInt(minor)), num(BigInt(patch))]);
  }

  // Counts the request and logs it with `address`, else with the first address of its query. Returns a 401
  // response when the request has no test API key, and a 500 response when the test failed its path.
  private refuseWithoutKey(
    request: { readonly url: string; readonly headers: Headers },
    address: string | null = null,
    method: string | null = null
  ): Response | null {
    this.requestCount += 1;
    if (request.headers.get('X-API-Key') !== FAKE_API_KEY) {
      return HttpResponse.json({ ok: false, error: 'API key does not exist' }, { status: 401 });
    }

    const { pathname, searchParams } = new URL(request.url);
    const named = address ?? searchParams.get('address') ?? searchParams.get('account');
    const all = address === null ? searchParams.getAll('address') : [address];
    this.requests.push({ path: pathname, address: named, method });
    const limitKey = method !== null && (this.rateLimits.get(`method:${method}`) ?? 0) > 0 ? `method:${method}` : pathname;
    const limited = this.rateLimits.get(limitKey) ?? 0;
    if (limited > 0) {
      this.rateLimits.set(limitKey, limited - 1);

      return HttpResponse.json({ ok: false, error: 'Ratelimit exceed' }, { status: 429 });
    }
    if (this.failures.delete(pathname) || this.failingPaths.has(pathname) || all.some((each) => this.failingAddresses.has(each))) {
      return HttpResponse.json({ ok: false, error: 'the fake fails this request' }, { status: 500 });
    }

    return null;
  }

  /** The request handlers of the fake, for `network.use()`. */
  handlers(): ReturnType<typeof http.get>[] {
    return [
      http.get(`${V3}/masterchainInfo`, async ({ request }) => {
        const refused = this.refuseWithoutKey(request);
        if (refused !== null) {
          return refused;
        }

        const blockTime = String(Math.floor(this.blockTimeMs / 1000));
        await this.heldAnswer('/api/v3/masterchainInfo');

        return HttpResponse.json({ last: { gen_utime: blockTime } });
      }),
      http.get(`${V3}/accountStates`, ({ request }) => {
        // toncenter writes each address in the raw form, in upper case.
        const accounts = new URL(request.url).searchParams.getAll('address').flatMap((address) => {
          const account = this.accounts.get(address);

          return account === undefined
            ? []
            : [
                {
                  address: address.toUpperCase(),
                  status: account.status,
                  balance: account.balance.toString(),
                  code_boc: account.code,
                  data_boc: account.data,
                  last_transaction_lt: this.lastLtOf(address).toString()
                }
              ];
        });

        return this.refuseWithoutKey(request) ?? HttpResponse.json({ accounts });
      }),
      http.get(`${V3}/walletStates`, ({ request }) => {
        const wallets = new URL(request.url).searchParams.getAll('address').flatMap((address) => {
          const account = this.accounts.get(address);

          return account === undefined
            ? []
            : [{ address: address.toUpperCase(), status: account.status, balance: account.balance.toString(), seqno: this.seqnos.get(address) ?? null }];
        });

        return this.refuseWithoutKey(request) ?? HttpResponse.json({ wallets });
      }),
      http.get(`${V3}/transactions`, async ({ request }) => {
        const refused = this.refuseWithoutKey(request);
        if (refused !== null) {
          return refused;
        }

        const params = new URL(request.url).searchParams;
        const account = params.get('account') ?? '';
        const startLt = BigInt(params.get('start_lt') ?? '0');
        const found = this.transactions
          .filter((transaction) => transaction.account === account && transaction.lt >= startLt)
          .sort((a, b) => (a.lt < b.lt ? -1 : 1));
        await this.heldAnswer('/api/v3/transactions');

        return HttpResponse.json({ transactions: found.map(transactionJson) });
      }),
      http.get(`${V3}/traces`, ({ request }) => {
        const hash = new URL(request.url).searchParams.get('msg_hash');
        const found = this.transactions
          .filter((transaction) => transaction.inMessageHash === hash || transaction.traceOf === hash)
          .sort((a, b) => (a.lt < b.lt ? -1 : 1));
        // The account of a trace transaction is the raw address in upper case, as toncenter writes it.
        const traces =
          found.length === 0
            ? []
            : [
                {
                  trace_id: `trace-${hash}`,
                  external_hash: hash,
                  is_incomplete: false,
                  transactions_order: found.map(({ hash: txHash }) => txHash),
                  transactions: Object.fromEntries(
                    found.map((transaction) => [transaction.hash, { ...transactionJson(transaction), account: transaction.account.toUpperCase() }])
                  )
                }
              ];

        return this.refuseWithoutKey(request) ?? HttpResponse.json({ traces });
      }),
      http.post(`${V3}/runGetMethod`, async ({ request }) => {
        const { address, method, stack: args } = (await request.clone().json()) as {
          address: string;
          method: string;
          stack: readonly StackEntry[];
        };
        const refused = this.refuseWithoutKey(request, address, method);
        if (refused !== null) {
          return refused;
        }

        if (this.failGetMethodsWithoutAccount && !this.accounts.has(address)) {
          return HttpResponse.json({ ok: false, error: 'the fake has no account at this address' }, { status: 500 });
        }

        const methods = this.getMethods.get(address);
        const stack = methods === undefined ? undefined : (methods.get(methodKey(method, args)) ?? methods.get(method));

        return HttpResponse.json(
          stack === undefined ? { gas_used: 0, exit_code: 11, stack: [] } : { gas_used: 0, exit_code: 0, stack }
        );
      }),
      http.post(`${V3}/message`, async ({ request }) => {
        const refused = this.refuseWithoutKey(request);
        if (refused !== null) {
          return refused;
        }

        await this.heldAnswer('/api/v3/message');
        if (this.failSends) {
          return HttpResponse.json({ ok: false, error: 'the fake refuses each send' }, { status: 500 });
        }

        const { boc } = (await request.json()) as { boc: string };
        this.sentBocs.push(boc);

        return HttpResponse.json({ message_hash: `fake-hash-${this.sentBocs.length}` });
      }),
      http.get(`${V3}/walletInformation`, async ({ request }) => {
        const address = new URL(request.url).searchParams.get('address') ?? '';
        await this.seqnoReadTurn();

        const account = this.accounts.get(address);
        const balance = (account === undefined ? 0n : account.balance).toString();
        const status = account === undefined ? 'uninit' : account.status;

        return this.refuseWithoutKey(request) ?? HttpResponse.json({ status, balance, seqno: this.seqnos.get(address) ?? 0 });
      }),
      http.get(`${V3}/jetton/wallets`, ({ request }) => {
        const wallets = new URL(request.url).searchParams.getAll('address').flatMap((address) => {
          const balance = this.jettonBalances.get(address);

          return balance === undefined ? [] : [{ address: address.toUpperCase(), balance: balance.toString() }];
        });

        return this.refuseWithoutKey(request) ?? HttpResponse.json({ jetton_wallets: wallets });
      }),
      http.get(`${V2}/getConfigParam`, ({ request }) => {
        const index = new URL(request.url).searchParams.get('config_id');
        const bytes = index === '21' ? gasParam(this.feePrices) : index === '25' ? forwardParam(this.feePrices) : null;
        if (bytes === null) {
          this.requestCount += 1;

          return HttpResponse.json({ ok: false, error: 'the fake holds only parameters 21 and 25' }, { status: 500 });
        }

        return this.refuseWithoutKey(request) ?? HttpResponse.json({ ok: true, result: { config: { bytes } } });
      })
    ];
  }
}

/** Creates a fake TON API and puts its handlers on the network of the test. */
export const useFakeTonApi = (): FakeTonApi => {
  const fake = new FakeTonApi();
  network.use(...fake.handlers());

  return fake;
};
