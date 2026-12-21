import { Address } from '@ton/core';
import { nowMs } from './clock';
import type { RequestBudget } from './request-budget';

// The client of the TON HTTP API (architecture.md, *TON HTTP API*). It uses toncenter API v3, and
// API v2 for the one call that v3 does not have: a config parameter.

/**
 * One entry of a TVM stack, as toncenter writes it. A number is hex text, for example `0x1f`. A cell
 * and a slice are base64 BOCs. A get method argument is only a number, a cell or a slice: toncenter
 * refuses each other argument type.
 *
 * toncenter writes no `null` type. Its stack comes from tonlib, and tonlib writes a TVM null as a
 * `list` with no elements, and a chain of pairs that ends in null as a `list` of the first value of
 * each pair. Each other tuple, also an empty tuple, is a `tuple`. So `{"type":"list","value":[]}` is
 * a TVM null, and `{"type":"tuple","value":[]}` is an empty tuple. Evidence: tonlib
 * `TonlibClient.cpp`, `is_list` and `to_tonlib_api`, and ton-index-go `index/proxy.go`,
 * `DecodeStackEntry`. Testnet toncenter gave `[{"type":"list","value":[]}]` for `get_seats()` of a
 * table with no seat.
 */
export type StackEntry =
  | { readonly type: 'num' | 'cell' | 'slice'; readonly value: string }
  | { readonly type: 'list' | 'tuple'; readonly value: readonly StackEntry[] };

export interface AccountState {
  readonly status: 'active' | 'uninit' | 'frozen' | 'nonexist';
  readonly balance: bigint;
  /** The code cell as a base64 BOC, or `null` when the account has no code. */
  readonly code: string | null;
  /** The data cell as a base64 BOC, or `null` when the account has no data. */
  readonly data: string | null;
  readonly lastLt: bigint;
}

/** The seqno, the TON balance and the account status of a wallet. */
export interface WalletState {
  readonly seqno: number;
  readonly balance: bigint;
  readonly status: string;
}

const UNKNOWN_ACCOUNT: AccountState = { status: 'uninit', balance: 0n, code: null, data: null, lastLt: 0n };

// Finds the entry of an address in a toncenter list. toncenter can write an address in another form
// than the request, for example the raw form in upper case.
const byAddress = <T extends { readonly address: string }>(entries: readonly T[]): ((address: string) => T | undefined) => {
  const entryOf = new Map(entries.map((entry) => [Address.parse(entry.address).toRawString(), entry]));

  return (address) => entryOf.get(Address.parse(address).toRawString());
};

export interface TonTransaction {
  readonly hash: string;
  readonly lt: bigint;
  /** The block time of the transaction, in Unix milliseconds. */
  readonly nowMs: number;
  readonly inMessageHash: string | null;
  /** The sender of the inbound message, or `null` for an external message. */
  readonly inMessageSource: string | null;
  /** The body of the inbound message as a base64 BOC, or `null` when the transaction has no inbound message. */
  readonly inMessageBody: string | null;
  /** The exit code of a failed transaction, or `null` when the transaction did not fail. */
  readonly exitCode: number | null;
  /** The body of each external out message, as a base64 BOC. A contract event is such a message. */
  readonly events: readonly string[];
  /** Each internal out message: its destination and its body as a base64 BOC. */
  readonly outMessages: readonly { readonly destination: string; readonly body: string }[];
}

/** A transaction of a trace, with the address of its account as toncenter writes it. */
export interface TraceTransaction extends TonTransaction {
  readonly account: string;
}

export interface GetMethodResult {
  readonly exitCode: number;
  readonly stack: readonly StackEntry[];
}

/** The status of a toncenter answer above the rate limit of the API key. */
export const RATE_LIMITED = 429;

// The wait before the second try after a 429 answer: the toncenter limit is a count for each 1 s.
// Each next wait is two times the wait before it (architecture.md, *TON HTTP API*, **Rate limit answer**).
const RATE_LIMIT_WAIT_MS = 1_000;
// The most tries after the first 429 answer: the waits are 1 s, 2 s, 4 s and 8 s.
const RATE_LIMIT_RETRIES = 4;

/**
 * A request to the TON HTTP API that failed: a network error or a status that is not 2xx. A 429 answer
 * gives this error after the last try, or when the deadline of the caller stops the tries.
 */
export class TonApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = 'TonApiError';
    this.status = status;
  }
}

interface TonApiOptions {
  /** The base URL of API v3, for example `https://testnet.toncenter.com/api/v3`. */
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly fetch: typeof fetch;
  /** The request budget of the object that owns the client. A client with no budget is not paced. */
  readonly budget?: RequestBudget;
  /** The deadline of the caller in Unix milliseconds. It stops the tries after a 429 answer. */
  readonly deadlineMs?: number;
}

interface RawTransaction {
  readonly hash: string;
  readonly lt: string;
  readonly now: number;
  readonly in_msg: {
    readonly hash: string;
    readonly source?: string | null;
    readonly message_content?: { readonly body?: string | null };
  } | null;
  readonly description?: {
    readonly aborted?: boolean;
    readonly compute_ph?: { readonly success?: boolean; readonly exit_code?: number };
    readonly action?: { readonly result_code?: number };
  };
  readonly out_msgs: readonly {
    readonly created_lt: string;
    readonly destination: string | null;
    readonly message_content: { readonly body: string };
  }[];
}

const V3_SUFFIX = '/v3';

// The most transactions that one read gets. toncenter allows up to 256 for each request.
const TRANSACTION_PAGE = 256;

// A failed transaction has the aborted flag. Its exit code comes from the compute phase, or from the
// action phase when the compute phase succeeded.
const exitCodeOf = (description: RawTransaction['description']): number | null => {
  if (description === undefined || description.aborted !== true) {
    return null;
  }

  const { compute_ph: compute, action } = description;
  if (compute !== undefined && compute.success !== true && compute.exit_code !== undefined) {
    return compute.exit_code;
  }

  return action === undefined || action.result_code === undefined ? null : action.result_code;
};

const transactionOf = ({ hash, lt, now, in_msg: inMessage, out_msgs: outMessages, description }: RawTransaction): TonTransaction => ({
  hash,
  lt: BigInt(lt),
  nowMs: now * 1000,
  inMessageHash: inMessage === null ? null : inMessage.hash,
  inMessageSource: inMessage === null ? null : (inMessage.source ?? null),
  inMessageBody: inMessage === null || inMessage.message_content === undefined ? null : (inMessage.message_content.body ?? null),
  exitCode: exitCodeOf(description),
  // An external out message has no destination. The created lt gives the order of the sends.
  events: outMessages
    .filter(({ destination }) => destination === null)
    .map(({ created_lt: createdLt, message_content: { body } }) => ({ createdLt: BigInt(createdLt), body }))
    .sort((a, b) => (a.createdLt < b.createdLt ? -1 : a.createdLt > b.createdLt ? 1 : 0))
    .map(({ body }) => body),
  outMessages: outMessages.flatMap(({ destination, message_content: { body } }) => (destination === null ? [] : [{ destination, body }]))
});

/** Reads the chain through toncenter. Each method throws `TonApiError` on a failed request. */
export class TonApi {
  private readonly options: TonApiOptions;
  private readonly v3: string;
  private readonly v2: string;
  private readonly apiKey: string;
  private readonly fetch: typeof fetch;
  private readonly budget: RequestBudget | null;
  private readonly paced: boolean;
  private readonly deadlineMs: number | null;

  /**
   * @param options - `baseUrl`: the base URL of API v3. It must end in `/v3`, else the constructor
   *   throws. `apiKey`: the toncenter API key. `fetch`: the fetch function for each request.
   *   `budget`: the request budget of the owner. Each request takes one request of it, and a refused
   *   request throws `BudgetSpentError` with no request.
   * @param paced - False for a view whose requests the budget counts and never refuses.
   */
  constructor(options: TonApiOptions, paced = true) {
    this.options = options;
    this.deadlineMs = options.deadlineMs ?? null;
    this.budget = options.budget ?? null;
    this.paced = paced;
    this.v3 = options.baseUrl.replace(/\/+$/, '');
    if (!this.v3.endsWith(V3_SUFFIX)) {
      throw new Error(`The TON API URL must end in ${V3_SUFFIX}: ${options.baseUrl}`);
    }

    this.v2 = `${this.v3.slice(0, -V3_SUFFIX.length)}/v2`;
    this.apiKey = options.apiKey;
    // The global fetch of workerd throws 'Illegal invocation' with a receiver other than globalThis.
    this.fetch = options.fetch.bind(globalThis);
  }

  /**
   * A view of this client with the same budget, whose requests the budget counts and never refuses.
   * For a read that cannot stop in the middle, such as the first start of an object.
   */
  unpaced(): TonApi {
    return new TonApi(this.options, false);
  }

  /**
   * A view of this client whose requests stop their 429 tries at a deadline of the caller, for example
   * the expiry time of a message. The view keeps the budget and the pacing of this client.
   *
   * @param deadlineMs - The deadline in Unix milliseconds.
   * @returns The view.
   */
  withDeadline(deadlineMs: number): TonApi {
    return new TonApi({ ...this.options, deadlineMs }, this.paced);
  }

  /** True when the budget lets this client send one more request in the current step. */
  hasRoom(): boolean {
    return this.budget === null || !this.paced || this.budget.hasRoom();
  }

  private async request<T>(url: string, init: RequestInit = {}): Promise<T> {
    if (this.budget !== null) {
      this.budget.take(this.paced);
    }

    const headers = { 'X-API-Key': this.apiKey, ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) };
    const send = (): Promise<Response> =>
      this.fetch(url, { ...init, headers }).catch((error: unknown) => {
        throw new TonApiError(`TON HTTP API request failed: ${String(error)}`, null);
      });
    let response = await send();
    for (let retry = 0; response.status === RATE_LIMITED; retry += 1) {
      // A second POST /message with the same BOC is safe: the chain accepts one message for each seqno.
      // The body of a 429 answer is never read, so the client cancels it to free the connection.
      await response.body?.cancel();
      const waitMs = RATE_LIMIT_WAIT_MS * 2 ** retry;
      const rateLimited = new TonApiError(`TON HTTP API answered ${RATE_LIMITED} after ${retry + 1} tries`, RATE_LIMITED);
      if (retry === RATE_LIMIT_RETRIES || this.passes(nowMs() + waitMs)) {
        throw rateLimited;
      }

      await scheduler.wait(waitMs);
      if (this.passes(nowMs())) {
        throw rateLimited;
      }
      if (this.budget !== null) {
        this.budget.take(false);
      }

      response = await send();
    }
    if (!response.ok) {
      throw new TonApiError(`TON HTTP API answered ${response.status}: ${await response.text()}`, response.status);
    }

    return (await response.json()) as T;
  }

  // True when the time is at or after the deadline of the caller.
  private passes(time: number): boolean {
    return this.deadlineMs !== null && time >= this.deadlineMs;
  }

  // The params are pairs, so a list parameter such as `address` can repeat.
  private get<T>(path: string, params: Record<string, string> | readonly (readonly [string, string])[]): Promise<T> {
    const query = new URLSearchParams(Array.isArray(params) ? [...params] : Object.entries(params));

    return this.request<T>(`${this.v3}${path}?${query.toString()}`);
  }

  private post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(`${this.v3}${path}`, { method: 'POST', body: JSON.stringify(body) });
  }

  /**
   * Reads the state of an account with its code cell and its data cell.
   *
   * @param address - The account address.
   * @returns The state. An account that toncenter does not know reads as `uninit` with no code.
   */
  async getAccountState(address: string): Promise<AccountState> {
    return (await this.getAccountStates([address])).get(address) ?? UNKNOWN_ACCOUNT;
  }

  /**
   * Reads the states of several accounts with one request (`address` is a list parameter of
   * `/accountStates`).
   *
   * @param addresses - The raw account addresses.
   * @returns The state of each address, keyed by the address as the caller gave it. An account that
   *   toncenter does not know reads as `uninit` with no code.
   */
  async getAccountStates(addresses: readonly string[]): Promise<Map<string, AccountState>> {
    const { accounts } = await this.get<{
      accounts: readonly {
        address: string;
        status: AccountState['status'];
        balance: string;
        code_boc: string | null;
        data_boc: string | null;
        last_transaction_lt: string | null;
      }[];
    }>('/accountStates', [...addresses.map((address) => ['address', address] as const), ['include_boc', 'true']]);
    const found = byAddress(accounts);

    return new Map(
      addresses.map((address) => {
        const account = found(address);

        return [
          address,
          account === undefined
            ? UNKNOWN_ACCOUNT
            : {
                status: account.status,
                balance: BigInt(account.balance),
                code: account.code_boc,
                data: account.data_boc,
                lastLt: BigInt(account.last_transaction_lt ?? '0')
              }
        ];
      })
    );
  }

  /**
   * Reads the transactions of an account after an lt, in the order of their lt.
   *
   * @param address - The account address.
   * @param afterLt - The lt after which the read starts. A transaction at this lt is not in the result.
   * @returns At most one page of transactions.
   */
  async getTransactions(address: string, afterLt: bigint): Promise<readonly TonTransaction[]> {
    const { transactions } = await this.get<{ transactions: readonly RawTransaction[] }>('/transactions', {
      account: address,
      start_lt: (afterLt + 1n).toString(),
      sort: 'asc',
      limit: String(TRANSACTION_PAGE)
    });

    return transactions.map(transactionOf);
  }

  /** Reads the block time of the last masterchain block, in Unix milliseconds. */
  async getBlockTime(): Promise<number> {
    const { last } = await this.get<{ last: { gen_utime: string } }>('/masterchainInfo', {});

    return Number(last.gen_utime) * 1000;
  }

  /**
   * Reads one config parameter of the chain.
   *
   * @param index - The parameter number, for example 21.
   * @returns The parameter cell as a base64 BOC.
   */
  async getConfigParam(index: number): Promise<string> {
    const { result } = await this.request<{ result: { config: { bytes: string } } }>(
      `${this.v2}/getConfigParam?${new URLSearchParams({ config_id: String(index) }).toString()}`
    );

    return result.config.bytes;
  }

  /**
   * Runs a get method of a contract.
   *
   * @param address - The contract address.
   * @param method - The get method name.
   * @param stack - The arguments.
   * @returns The exit code and the result stack.
   */
  async runGetMethod(address: string, method: string, stack: readonly StackEntry[]): Promise<GetMethodResult> {
    const result = await this.post<{ exit_code: number; stack: readonly StackEntry[] }>('/runGetMethod', {
      address,
      method,
      stack
    });

    return { exitCode: result.exit_code, stack: result.stack };
  }

  /**
   * Reads the trace of a message (`GET /api/v3/traces` with `msg_hash`). The trace holds each
   * transaction that the message started, also the later steps of other accounts, as far as toncenter
   * indexed them.
   *
   * @param hash - The hash of the external message that started the trace.
   * @returns Each transaction of the trace with its account, in the order of the trace. Empty when
   *   toncenter has no trace of the message yet.
   */
  async traceTransactions(hash: string): Promise<readonly TraceTransaction[]> {
    const { traces } = await this.get<{
      traces: readonly {
        readonly transactions_order?: readonly string[];
        readonly transactions: Readonly<Record<string, RawTransaction & { readonly account: string }>>;
      }[];
    }>('/traces', { msg_hash: hash, include_actions: 'false', limit: '1' });

    return traces.flatMap(({ transactions_order: order, transactions }) => {
      const raws = order === undefined ? Object.values(transactions) : order.flatMap((txHash) => transactions[txHash] ?? []);

      return raws.map((raw) => ({ ...transactionOf(raw), account: raw.account }));
    });
  }

  /**
   * Finds the transaction of one account in the trace of a message (see `traceTransactions`).
   *
   * @param hash - The hash of the external message that started the trace.
   * @param account - The account address.
   * @returns The transaction, or `null` when the indexed trace has no transaction of the account yet.
   */
  async findTraceTransaction(hash: string, account: string): Promise<TonTransaction | null> {
    const target = Address.parse(account);
    const found = (await this.traceTransactions(hash)).find((candidate) => Address.parse(candidate.account).equals(target));
    if (found === undefined) {
      return null;
    }

    const { account: _account, ...transaction } = found;

    return transaction;
  }

  /**
   * Sends an external message.
   *
   * @param boc - The message as a base64 BOC.
   * @returns The hash of the message.
   */
  async sendBoc(boc: string): Promise<string> {
    const { message_hash: hash } = await this.post<{ message_hash: string }>('/message', { boc });

    return hash;
  }

  /** Reads the seqno of a wallet. */
  async getWalletSeqno(address: string): Promise<number> {
    const { seqno } = await this.getWalletInformation(address);

    return seqno;
  }

  /**
   * Reads the seqno, the TON balance and the account status of a wallet with one request.
   *
   * @param address - The wallet address.
   * @returns The seqno (0 for a wallet with no seqno yet), the TON balance and the status.
   */
  async getWalletInformation(address: string): Promise<WalletState> {
    const { seqno, balance, status } = await this.get<{ seqno: number | null; balance: string | null; status: string }>(
      '/walletInformation',
      { address, use_v2: 'false' }
    );

    return { seqno: seqno ?? 0, balance: BigInt(balance ?? '0'), status };
  }

  /**
   * Reads the seqno, the TON balance and the status of several wallets with one request (`address`
   * is a list parameter of `/walletStates`).
   *
   * @param addresses - The raw wallet addresses.
   * @returns The state of each address, keyed by the address as the caller gave it. A wallet that
   *   toncenter does not know reads as `uninit` with seqno 0 and no TON.
   */
  async getWalletStates(addresses: readonly string[]): Promise<Map<string, WalletState>> {
    const { wallets } = await this.get<{
      wallets: readonly { address: string; status: string; balance: string | null; seqno: number | null }[];
    }>('/walletStates', addresses.map((address) => ['address', address] as const));
    const found = byAddress(wallets);

    return new Map(
      addresses.map((address) => {
        const wallet = found(address);

        return [
          address,
          wallet === undefined
            ? { seqno: 0, balance: 0n, status: 'uninit' }
            : { seqno: wallet.seqno ?? 0, balance: BigInt(wallet.balance ?? '0'), status: wallet.status }
        ];
      })
    );
  }

  /**
   * Reads the balances of several jetton wallets with one request (`address` is a list parameter of
   * `/jetton/wallets`).
   *
   * @param addresses - The raw addresses of the jetton wallets.
   * @returns The balance of each address, keyed by the address as the caller gave it. A jetton wallet
   *   that does not exist has the balance 0.
   */
  async getJettonBalances(addresses: readonly string[]): Promise<Map<string, bigint>> {
    const { jetton_wallets: wallets } = await this.get<{ jetton_wallets: readonly { address: string; balance: string }[] }>(
      '/jetton/wallets',
      [...addresses.map((address) => ['address', address] as const), ['limit', String(addresses.length)]]
    );
    const found = byAddress(wallets);

    return new Map(
      addresses.map((address) => {
        const wallet = found(address);

        return [address, wallet === undefined ? 0n : BigInt(wallet.balance)];
      })
    );
  }
}

/**
 * Builds the TON HTTP API client from the bindings of the Worker.
 *
 * @param env - The bindings: `TON_API_URL` and `TONCENTER_API_KEY`.
 * @param budget - The request budget of the object that owns the client. With none, the client is not paced.
 * @returns The client. It sends each request through the global fetch.
 */
export const tonApiOf = (env: Env, budget?: RequestBudget): TonApi =>
  new TonApi({ baseUrl: env.TON_API_URL, apiKey: env.TONCENTER_API_KEY, fetch, budget });
