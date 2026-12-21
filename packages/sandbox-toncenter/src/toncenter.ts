import { Address, Cell, Dictionary } from '@ton/core';
import type { TupleItem } from '@ton/core';
import { GetMethodError } from '@ton/sandbox';
import { SandboxChain } from './chain';
import type { TestKeyExport } from './keys';

/** The sandbox toncenter adapter: its API v3 base URL and the addresses of the seed. */
export interface SandboxToncenter {
  /** The base URL of API v3. It ends in `/api/v3`. */
  readonly url: string;
  readonly lobbyAddress: string;
  readonly jettonMasterAddress: string;
  readonly stop: () => Promise<void>;
}

export interface SandboxToncenterOptions {
  /** The port of the HTTP server. Port 0 takes a free port. */
  readonly port: number;
  readonly keys: TestKeyExport;
  /** The ed25519 secret key of the maintainer wallet as hex. */
  readonly maintainerSecretKey: string;
}

// A get method argument as toncenter takes it: toncenter refuses each other argument type.
type StackArgument = { readonly type: 'num' | 'cell' | 'slice'; readonly value: string };
// A result entry as toncenter writes it. toncenter writes a TVM null as a list with no elements, as
// tonlib does (see `StackEntry` in apps/backend/src/ton-api.ts).
type StackEntry = StackArgument | { readonly type: 'list'; readonly value: readonly [] };

// The exit code of a get method of an account that has no code.
const NO_CODE_EXIT = -13;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;

const numberText = (value: bigint): string => (value < 0n ? `-0x${(-value).toString(16)}` : `0x${value.toString(16)}`);

const tupleItemOf = (entry: StackArgument): TupleItem => {
  switch (entry.type) {
    case 'num':
      return { type: 'int', value: entry.value.startsWith('-') ? -BigInt(entry.value.slice(1)) : BigInt(entry.value) };
    case 'cell':
    case 'slice':
      return { type: entry.type, cell: Cell.fromBase64(entry.value) };
  }
};

const stackEntryOf = (item: TupleItem): StackEntry => {
  switch (item.type) {
    case 'int':
      return { type: 'num', value: numberText(item.value) };
    case 'cell':
    case 'slice':
      return { type: item.type, value: item.cell.toBoc().toString('base64') };
    case 'builder':
      return { type: 'cell', value: item.cell.toBoc().toString('base64') };
    case 'null':
      return { type: 'list', value: [] };
    default:
      throw new Error(`The adapter writes no ${item.type} stack entry`);
  }
};

/** The toncenter API v3 handlers of one sandbox chain. Each handler gives the JSON of the answer. */
const handlersOf = (chain: SandboxChain) => {
  const { blockchain } = chain;
  const accountOf = async (address: string) => {
    const contract = await blockchain.getContract(Address.parse(address));
    const { accountState } = contract;

    return {
      contract,
      status: accountState === undefined ? 'nonexist' : accountState.type,
      state: accountState !== undefined && accountState.type === 'active' ? accountState.state : null,
    };
  };
  const runGetMethod = async (address: string, method: string, stack: readonly StackArgument[]) => {
    const { state } = await accountOf(address);
    if (state === null) {
      return { exit_code: NO_CODE_EXIT, stack: [] };
    }
    try {
      const result = await blockchain.runGetMethod(Address.parse(address), method, stack.map(tupleItemOf));

      return { exit_code: result.exitCode, stack: result.stack.map(stackEntryOf) };
    } catch (error) {
      if (error instanceof GetMethodError) {
        return { exit_code: error.exitCode, stack: [] };
      }
      throw error;
    }
  };
  const walletOf = async (address: string) => {
    const { contract, status } = await accountOf(address);
    const seqno = status === 'active' ? await runGetMethod(address, 'seqno', []) : null;
    const [entry] = seqno === null ? [] : seqno.stack;

    return {
      address: Address.parse(address).toRawString(),
      status,
      balance: contract.balance.toString(),
      seqno: entry !== undefined && entry.type === 'num' ? Number(BigInt(entry.value)) : null,
    };
  };

  return {
    accountStates: async (addresses: readonly string[]) => ({
      accounts: await Promise.all(
        addresses.map(async (address) => {
          const { contract, status, state } = await accountOf(address);

          return {
            address: Address.parse(address).toRawString(),
            status,
            balance: contract.balance.toString(),
            code_boc: state === null || state.code === undefined || state.code === null ? null : state.code.toBoc().toString('base64'),
            data_boc: state === null || state.data === undefined || state.data === null ? null : state.data.toBoc().toString('base64'),
            last_transaction_lt: contract.lastTransactionLt.toString(),
          };
        }),
      ),
    }),
    transactions: (account: string, startLt: bigint, limit: number) => ({
      transactions: chain
        .transactionsOf(account)
        .filter(({ lt }) => BigInt(lt) >= startLt)
        .slice(0, limit)
        .map(({ account: _account, ...transaction }) => transaction),
    }),
    configParam: (id: number) => {
      const params = blockchain.config.beginParse().loadDictDirect(Dictionary.Keys.Int(32), Dictionary.Values.Cell());
      const param = params.get(id);

      return param === undefined ? null : { result: { config: { bytes: param.toBoc().toString('base64') } } };
    },
    runGetMethod,
    traces: (hash: string) => {
      const trace = chain.trace(hash);

      return { traces: trace === null ? [] : [{ transactions: Object.fromEntries(trace.map((transaction) => [transaction.hash, transaction])) }] };
    },
    walletInformation: async (address: string) => {
      const { status, balance, seqno } = await walletOf(address);

      return { status, balance, seqno };
    },
    walletStates: async (addresses: readonly string[]) => ({ wallets: await Promise.all(addresses.map(walletOf)) }),
    jettonWallets: async (addresses: readonly string[]) => ({
      jetton_wallets: (
        await Promise.all(
          addresses.map(async (address) => {
            const data = await runGetMethod(address, 'get_wallet_data', []);
            const [balance] = data.stack;

            return data.exit_code === 0 && balance !== undefined && balance.type === 'num'
              ? [{ address: Address.parse(address).toRawString(), balance: BigInt(balance.value).toString() }]
              : [];
          }),
        )
      ).flat(),
    }),
  };
};

type Handlers = ReturnType<typeof handlersOf>;

const text = (status: number, body: string): Response => new Response(body, { status });

// Routes one request to its handler. Each answer has the JSON form that `apps/backend/src/ton-api.ts` parses.
const route = async (request: Request, chain: SandboxChain, handlers: Handlers): Promise<Response> => {
  const { pathname, searchParams: params } = new URL(request.url);
  const one = (name: string): string => params.get(name) ?? '';
  const now = chain.followClock();
  switch (`${request.method} ${pathname}`) {
    case 'GET /api/v3/accountStates':
      return Response.json(await handlers.accountStates(params.getAll('address')));
    case 'GET /api/v3/transactions':
      return Response.json(handlers.transactions(one('account'), BigInt(one('start_lt') || '0'), Number(one('limit') || '256')));
    case 'GET /api/v3/masterchainInfo':
      return Response.json({ last: { gen_utime: String(now) } });
    case 'GET /api/v2/getConfigParam': {
      const answer = handlers.configParam(Number(one('config_id')));

      return answer === null ? text(NOT_FOUND, `The config has no parameter ${one('config_id')}`) : Response.json(answer);
    }
    case 'POST /api/v3/runGetMethod': {
      const { address, method, stack } = (await request.json()) as { address: string; method: string; stack: readonly StackArgument[] };

      return Response.json(await handlers.runGetMethod(address, method, stack));
    }
    case 'GET /api/v3/traces':
      return Response.json(handlers.traces(one('msg_hash')));
    case 'POST /api/v3/message': {
      const { boc } = (await request.json()) as { boc: string };
      try {
        return Response.json({ message_hash: await chain.send(boc) });
      } catch (error) {
        return text(BAD_REQUEST, `The sandbox refused the message: ${String(error)}`);
      }
    }
    case 'GET /api/v3/walletInformation':
      return Response.json(await handlers.walletInformation(one('address')));
    case 'GET /api/v3/walletStates':
      return Response.json(await handlers.walletStates(params.getAll('address')));
    case 'GET /api/v3/jetton/wallets':
      return Response.json(await handlers.jettonWallets(params.getAll('address')));
    default:
      return text(NOT_FOUND, `The adapter serves no ${request.method} ${pathname}`);
  }
};

/**
 * Starts the sandbox toncenter adapter: one seeded `@ton/sandbox` chain behind the toncenter endpoints
 * that the backend uses. The chain time follows the wall clock at each request. The adapter handles
 * one request at a time, in arrival order.
 *
 * @param options - The port, the test player wallets and the maintainer secret key.
 * @returns The base URL of API v3, the GameLobby and jetton master addresses, and the stop function.
 */
export const startSandboxToncenter = async (options: SandboxToncenterOptions): Promise<SandboxToncenter> => {
  const chain = await SandboxChain.seed(options.keys, options.maintainerSecretKey);
  const handlers = handlersOf(chain);
  let tail: Promise<unknown> = Promise.resolve();
  const server = Bun.serve({
    port: options.port,
    hostname: '127.0.0.1',
    fetch: (request) => {
      const answer = tail.then(() => route(request, chain, handlers));
      tail = answer.catch(() => undefined);

      return answer.catch((error: unknown) => text(500, `The adapter failed: ${String(error)}`));
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}/api/v3`,
    lobbyAddress: chain.lobbyAddress,
    jettonMasterAddress: chain.jettonMasterAddress,
    stop: () => server.stop(true),
  };
};
