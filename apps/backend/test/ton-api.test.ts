import { afterEach, describe, expect, test, vi } from 'vitest';
import { TonApi, TonApiError } from '../src/ton-api';
import { FAKE_START_MS, useFakeClock, useInstantWaits } from './fake-clock';
import { FAKE_API_KEY, useFakeTonApi } from './fake-ton-api';

const BASE_URL = 'https://toncenter.test/api/v3';
const BLOCK_TIME_PATH = '/api/v3/masterchainInfo';
const ACCOUNT = '0:1111111111111111111111111111111111111111111111111111111111111111';

const tonApiWith = (apiKey: string): TonApi => new TonApi({ baseUrl: BASE_URL, apiKey, fetch: (...args) => fetch(...args) });

describe('TON HTTP API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('architecture#4 the client reads the block time, the account state and the transactions after an lt', async () => {
    const fake = useFakeTonApi();
    fake.accounts.set(ACCOUNT, { status: 'active', balance: 5n, code: 'Y29kZQ==', data: 'ZGF0YQ==' });
    [10n, 20n, 30n].forEach((lt) =>
      fake.transactions.push({ account: ACCOUNT, hash: `h${lt}`, lt, nowMs: 1_766_300_000_000, inMessageHash: `m${lt}` })
    );
    const api = tonApiWith(FAKE_API_KEY);

    expect(await api.getBlockTime()).toBe(fake.blockTimeMs);
    expect(await api.getAccountState(ACCOUNT)).toEqual({
      status: 'active',
      balance: 5n,
      code: 'Y29kZQ==',
      data: 'ZGF0YQ==',
      lastLt: 30n
    });
    expect((await api.getTransactions(ACCOUNT, 10n)).map(({ lt }) => lt)).toEqual([20n, 30n]);
  });

  test('architecture#4 the client finds the transaction of one account in the trace of a message, and nothing before that account has a transaction in the trace', async () => {
    const fake = useFakeTonApi();
    const TABLE = '0:2222222222222222222222222222222222222222222222222222222222222222';
    fake.transactions.push({ account: ACCOUNT, hash: 'h1', lt: 1n, nowMs: 1_766_300_000_000, inMessageHash: 'ext1' });
    const api = tonApiWith(FAKE_API_KEY);
    const beforeTable = await api.findTraceTransaction('ext1', TABLE);
    fake.transactions.push({ account: TABLE, hash: 'h2', lt: 2n, nowMs: 1_766_300_000_000, inMessageHash: 'int2', traceOf: 'ext1', exitCode: 1100 });

    expect(beforeTable).toBeNull();
    expect(await api.findTraceTransaction('ext1', TABLE.toLowerCase())).toEqual({
      hash: 'h2',
      lt: 2n,
      nowMs: 1_766_300_000_000,
      inMessageHash: 'int2',
      inMessageSource: null,
      inMessageBody: null,
      exitCode: 1100,
      events: [],
      outMessages: []
    });
    expect(await api.findTraceTransaction('ext9', TABLE)).toBeNull();
    expect(fake.requests.map(({ path }) => path)).toEqual(['/api/v3/traces', '/api/v3/traces', '/api/v3/traces']);
  });

  test('architecture#2 the client gives the sender, the body and the exit code of a failed transaction, and no exit code for a transaction that succeeded', async () => {
    const fake = useFakeTonApi();
    fake.transactions.push(
      { account: ACCOUNT, hash: 'h1', lt: 1n, nowMs: 0, inMessageHash: 'm1', inMessage: { source: '0:AB', body: 'Ym9keQ==' }, exitCode: 1100 },
      { account: ACCOUNT, hash: 'h2', lt: 2n, nowMs: 0, inMessageHash: 'm2', inMessage: { source: '0:AB', body: 'Ym9keQ==' } }
    );
    const transactions = await tonApiWith(FAKE_API_KEY).getTransactions(ACCOUNT, 0n);

    expect(transactions.map(({ inMessageSource, inMessageBody, exitCode }) => ({ inMessageSource, inMessageBody, exitCode }))).toEqual([
      { inMessageSource: '0:AB', inMessageBody: 'Ym9keQ==', exitCode: 1100 },
      { inMessageSource: '0:AB', inMessageBody: 'Ym9keQ==', exitCode: null }
    ]);
  });

  test('architecture#4 the client gives the body of each external out message of a transaction as an event', async () => {
    const fake = useFakeTonApi();
    fake.transactions.push({
      account: ACCOUNT,
      hash: 'h1',
      lt: 1n,
      nowMs: 1_766_300_000_000,
      inMessageHash: null,
      events: ['ZXZlbnQx', 'ZXZlbnQy']
    });

    expect((await tonApiWith(FAKE_API_KEY).getTransactions(ACCOUNT, 0n)).map(({ events }) => events)).toEqual([
      ['ZXZlbnQx', 'ZXZlbnQy']
    ]);
  });

  test('architecture#4 the client gives the events of a transaction in the order that the contract sent them, also when the response lists them in a different order', async () => {
    const outMessage = (createdLt: string, body: string, destination: string | null = null) => ({
      created_lt: createdLt,
      destination,
      message_content: { body }
    });
    const transaction = {
      hash: 'h1',
      lt: '100',
      now: 1_766_300_000,
      in_msg: null,
      out_msgs: [outMessage('103', 'third'), outMessage('101', 'first'), outMessage('104', 'internal', ACCOUNT), outMessage('102', 'second')]
    };
    const api = new TonApi({ baseUrl: BASE_URL, apiKey: FAKE_API_KEY, fetch: async () => Response.json({ transactions: [transaction] }) });

    expect((await api.getTransactions(ACCOUNT, 0n)).map(({ events }) => events)).toEqual([['first', 'second', 'third']]);
  });

  test('architecture#4 the client gives each internal out message of a transaction with its destination, and no event in that list', async () => {
    const fake = useFakeTonApi();
    fake.transactions.push({
      account: ACCOUNT,
      hash: 'h1',
      lt: 1n,
      nowMs: 0,
      inMessageHash: null,
      events: ['ZXZlbnQx'],
      outMessages: [{ destination: '0:AB', body: 'cmVwbHk=' }]
    });
    const [transaction] = await tonApiWith(FAKE_API_KEY).getTransactions(ACCOUNT, 0n);

    expect(transaction?.outMessages).toEqual([{ destination: '0:AB', body: 'cmVwbHk=' }]);
    expect(transaction?.events).toEqual(['ZXZlbnQx']);
  });

  test('architecture#4 the client reads an account with no state as uninit', async () => {
    useFakeTonApi();

    expect(await tonApiWith(FAKE_API_KEY).getAccountState(ACCOUNT)).toEqual({
      status: 'uninit',
      balance: 0n,
      code: null,
      data: null,
      lastLt: 0n
    });
  });

  test('architecture#4 the client runs a get method, reads config parameters, wallets and jetton balances, and sends a BOC', async () => {
    const fake = useFakeTonApi();
    fake.setTableVersion(ACCOUNT, [0, 1, 0]);
    fake.seqnos.set(ACCOUNT, 7);
    fake.jettonBalances.set(ACCOUNT, 1_000n);
    const api = tonApiWith(FAKE_API_KEY);

    expect(await api.runGetMethod(ACCOUNT, 'get_version', [])).toEqual({
      exitCode: 0,
      stack: [
        { type: 'num', value: '0x0' },
        { type: 'num', value: '0x1' },
        { type: 'num', value: '0x0' }
      ]
    });
    expect(await api.getConfigParam(21)).toMatch(/^te6/);
    expect(await api.getWalletSeqno(ACCOUNT)).toBe(7);
    fake.accounts.set(ACCOUNT, { status: 'active', balance: 900n, code: null, data: null });
    expect(await api.getWalletInformation(ACCOUNT)).toEqual({ seqno: 7, balance: 900n, status: 'active' });
    expect(await api.getJettonBalances([ACCOUNT])).toEqual(new Map([[ACCOUNT, 1_000n]]));
    expect(await api.sendBoc('Ym9j')).toBe('fake-hash-1');
    expect(fake.sentBocs).toEqual(['Ym9j']);
  });

  test('architecture#4 the client reads the accounts, the wallets and the jetton balances of several addresses with one request each', async () => {
    const fake = useFakeTonApi();
    const OTHER = '0:2222222222222222222222222222222222222222222222222222222222222222';
    fake.accounts.set(ACCOUNT, { status: 'active', balance: 5n, code: null, data: null });
    fake.transactions.push({ account: ACCOUNT, hash: 'h1', lt: 9n, nowMs: 0, inMessageHash: null });
    fake.seqnos.set(ACCOUNT, 3);
    fake.jettonBalances.set(ACCOUNT, 7n);
    const api = tonApiWith(FAKE_API_KEY);

    expect(await api.getAccountStates([ACCOUNT, OTHER])).toEqual(
      new Map([
        [ACCOUNT, { status: 'active', balance: 5n, code: null, data: null, lastLt: 9n }],
        [OTHER, { status: 'uninit', balance: 0n, code: null, data: null, lastLt: 0n }]
      ])
    );
    expect(await api.getWalletStates([ACCOUNT, OTHER])).toEqual(
      new Map([
        [ACCOUNT, { seqno: 3, balance: 5n, status: 'active' }],
        [OTHER, { seqno: 0, balance: 0n, status: 'uninit' }]
      ])
    );
    expect(await api.getJettonBalances([ACCOUNT, OTHER])).toEqual(
      new Map([
        [ACCOUNT, 7n],
        [OTHER, 0n]
      ])
    );
    expect(fake.requests.map(({ path }) => path)).toEqual(['/api/v3/accountStates', '/api/v3/walletStates', '/api/v3/jetton/wallets']);
  });

  test('architecture#4 a failed request throws TonApiError with the status', async () => {
    useFakeTonApi();

    const error = await tonApiWith('wrong-key')
      .getBlockTime()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TonApiError);
    expect(error).toMatchObject({ status: 401 });
  });

  test('architecture#4 the client calls its fetch with no receiver, as the bare global fetch of workerd needs', async () => {
    const fake = useFakeTonApi();
    // The global fetch of workerd throws 'Illegal invocation' when it runs with a receiver other than globalThis.
    function receiverCheckedFetch(this: unknown, ...args: Parameters<typeof fetch>): Promise<Response> {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError('Illegal invocation');
      }

      return fetch(...args);
    }

    expect(await new TonApi({ baseUrl: BASE_URL, apiKey: FAKE_API_KEY, fetch: receiverCheckedFetch }).getBlockTime()).toBe(
      fake.blockTimeMs
    );
  });

  test('architecture#4 the client refuses a base URL that does not end in /v3', () => {
    const create = (baseUrl: string): TonApi => new TonApi({ baseUrl, apiKey: FAKE_API_KEY, fetch });

    expect(() => create('https://toncenter.test/api/v2')).toThrow('The TON API URL must end in /v3: https://toncenter.test/api/v2');
    expect(create(`${BASE_URL}/`)).toBeInstanceOf(TonApi);
  });

  test('architecture#4 on HTTP 429 the client sends the same request again after 1 s, 2 s and 4 s, and the read succeeds', async () => {
    const fake = useFakeTonApi();
    const waits = useInstantWaits();
    fake.rateLimitNext(BLOCK_TIME_PATH, 3);

    expect(await tonApiWith(FAKE_API_KEY).getBlockTime()).toBe(fake.blockTimeMs);
    expect(fake.requests.map(({ path }) => path)).toEqual(Array<string>(4).fill(BLOCK_TIME_PATH));
    expect(waits).toEqual([1_000, 2_000, 4_000]);
  });

  test('architecture#4 the client cancels the body of the first 429 answer before it sends the request again', async () => {
    const fake = useFakeTonApi();
    const events: string[] = [];
    let calls = 0;
    const rateLimitedFirst: typeof fetch = async (...args) => {
      calls += 1;
      if (calls > 1) {
        events.push('second request');
        return fetch(...args);
      }
      const body = new ReadableStream<Uint8Array>({ cancel: () => void events.push('body cancelled') });
      return new Response(body, { status: 429 });
    };
    const api = new TonApi({ baseUrl: BASE_URL, apiKey: FAKE_API_KEY, fetch: rateLimitedFirst });

    expect(await api.getBlockTime()).toBe(fake.blockTimeMs);
    expect(events).toEqual(['body cancelled', 'second request']);
  });

  test('architecture#4 after 5 tries with HTTP 429, with waits of 1 s, 2 s, 4 s and 8 s, the request fails with the 429 error', async () => {
    const fake = useFakeTonApi();
    const waits = useInstantWaits();
    fake.rateLimitNext(BLOCK_TIME_PATH, 6);
    const error = await tonApiWith(FAKE_API_KEY).getBlockTime().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TonApiError);
    expect(error).toMatchObject({ status: 429 });
    expect(fake.requests).toHaveLength(5);
    expect(waits).toEqual([1_000, 2_000, 4_000, 8_000]);
  });

  test('architecture#4 the deadline of the caller stops the 429 tries before the wait that would pass it', async () => {
    useFakeClock(FAKE_START_MS);
    const fake = useFakeTonApi();
    const waits = useInstantWaits();
    fake.rateLimitNext(BLOCK_TIME_PATH, 6);
    const error = await tonApiWith(FAKE_API_KEY)
      .withDeadline(FAKE_START_MS + 5_000)
      .getBlockTime()
      .catch((caught: unknown) => caught);

    // After the waits of 1 s and 2 s, the wait of 4 s ends after the deadline.
    expect(error).toMatchObject({ status: 429 });
    expect(waits).toEqual([1_000, 2_000]);
    expect(fake.requests).toHaveLength(3);
  });

  test('architecture#4 a deadline that a wait passes sends no further try', async () => {
    useFakeClock(FAKE_START_MS);
    const fake = useFakeTonApi();
    // Each wait also takes 10 s, as a slow answer does.
    useInstantWaits(10_000);
    fake.rateLimitNext(BLOCK_TIME_PATH, 6);
    const error = await tonApiWith(FAKE_API_KEY)
      .withDeadline(FAKE_START_MS + 5_000)
      .getBlockTime()
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 429 });
    expect(fake.requests).toHaveLength(1);
  });

  test('architecture#4 the client sends no second request after a 500 answer', async () => {
    const fake = useFakeTonApi();
    fake.failNextRequest(BLOCK_TIME_PATH);
    const error = await tonApiWith(FAKE_API_KEY).getBlockTime().catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 500 });
    expect(fake.requests).toHaveLength(1);
  });
});
