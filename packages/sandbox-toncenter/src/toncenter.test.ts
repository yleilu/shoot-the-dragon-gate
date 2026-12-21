import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Address, beginCell, Cell, external, internal, SendMode, storeMessage } from '@ton/core';
import { defaultConfig } from '@ton/sandbox';
import { contractCode, feePricesFromParams, feePricesOf, GameLobby, JettonMinter, JettonWallet } from '@stdg/contracts-ts';
import { getterProvider } from '../../../apps/backend/src/reads';
import { TonApi, TonApiError } from '../../../apps/backend/src/ton-api';
import { TEST_KEYS, testnetWalletOf } from './keys';
import { startSandboxToncenter } from './toncenter';
import type { SandboxToncenter } from './toncenter';

const UNIT = 1_000_000_000n;
const PLAYER_DGS = 200n * UNIT;
// The player wallets get 10 TON from the operator. The transfer fees come from the operator.
const PLAYER_TON = 10n * UNIT;
const TRANSFER_TON = UNIT;

let adapter: SandboxToncenter;
let api: TonApi;

beforeAll(async () => {
  adapter = await startSandboxToncenter({ port: 0, keys: TEST_KEYS, maintainerSecretKey: TEST_KEYS.maintainerSecretKey });
  api = new TonApi({ baseUrl: adapter.url, apiKey: 'dummy', fetch });
});

afterAll(async () => {
  await adapter.stop();
});

const player = (index: number): ReturnType<typeof testnetWalletOf> => {
  const wallet = TEST_KEYS.wallets[index];
  if (wallet === undefined) {
    throw new Error(`test-keys.json has no wallet ${index}`);
  }

  return testnetWalletOf(wallet.secretKey);
};

/** A signed v5r1 transfer of 1 TON from a player wallet, as the base64 BOC of an external message. */
const signedTransfer = async (index: number, to: Address): Promise<string> => {
  const { contract, secretKey } = player(index);
  const { seqno, status } = await api.getWalletInformation(contract.address.toRawString());
  const body = contract.createTransfer({
    seqno,
    secretKey,
    sendMode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
    messages: [internal({ to, value: TRANSFER_TON, bounce: false })],
  });
  const message = external({ to: contract.address, init: status === 'active' ? undefined : contract.init, body });

  return beginCell().store(storeMessage(message)).endCell().toBoc().toString('base64');
};

describe('sandbox toncenter adapter', () => {
  test('demo#1 each address of test-keys.json is the v5r1 testnet address of its key', () => {
    TEST_KEYS.wallets.forEach(({ address, secretKey }) => {
      const { contract } = testnetWalletOf(secretKey);

      expect(contract.address.toString({ testOnly: true, bounceable: false })).toBe(address);
    });
  });

  test('demo#3 the account state of GameLobby holds the build code of GameLobby', async () => {
    const lobby = await api.getAccountState(adapter.lobbyAddress);
    const states = await api.getAccountStates([adapter.lobbyAddress, adapter.jettonMasterAddress]);

    expect(lobby.status).toBe('active');
    expect(lobby.code === null ? null : Cell.fromBase64(lobby.code).hash().equals(contractCode('GameLobby').hash())).toBe(true);
    expect(lobby.lastLt).toBeGreaterThan(0n);
    expect(states.get(adapter.jettonMasterAddress)?.status).toBe('active');
  });

  test('demo#3 a get method of GameLobby gives the jetton master and the first table index', async () => {
    const lobby = GameLobby.fromAddress(Address.parse(adapter.lobbyAddress));

    const index = await lobby.getNextTableIndex(getterProvider(api, adapter.lobbyAddress));

    expect(index).toBe(0n);
  });

  test('demo#3 a get method that returns a TVM null gives the toncenter form of a null, a list with no elements', async () => {
    // GameLobby has no pending open at the start, so `get_pending_opens()` returns an empty map: a TVM null.
    const { stack } = await api.runGetMethod(adapter.lobbyAddress, 'get_pending_opens', []);
    const opens = await GameLobby.fromAddress(Address.parse(adapter.lobbyAddress)).getPendingOpens(getterProvider(api, adapter.lobbyAddress));

    expect(stack).toEqual([{ type: 'list', value: [] }]);
    expect(opens.size).toBe(0);
  });

  test('demo#3 a player wallet before its first message has seqno 0 and the TON of the start funding', async () => {
    const address = player(4).contract.address.toRawString();

    const information = await api.getWalletInformation(address);
    const states = await api.getWalletStates([address]);

    expect(information).toEqual({ seqno: 0, balance: PLAYER_TON, status: 'uninit' });
    expect(states.get(address)).toEqual(information);
  });

  test('demo#3 the jetton wallet of each player wallet holds the 200 DGS of the start funding', async () => {
    const master = Address.parse(adapter.jettonMasterAddress);
    const minter = JettonMinter.fromAddress(master);
    const jettonWallets = await Promise.all(
      TEST_KEYS.wallets.map(async (_, index) =>
        (await minter.getWalletAddress(getterProvider(api, adapter.jettonMasterAddress), player(index).contract.address)).toRawString(),
      ),
    );

    const balances = await api.getJettonBalances(jettonWallets);

    expect(jettonWallets.map((address) => balances.get(address))).toEqual(TEST_KEYS.wallets.map(() => PLAYER_DGS));
    const [first = ''] = jettonWallets;
    const data = await JettonWallet.fromAddress(Address.parse(first)).getWalletData(getterProvider(api, first));
    expect(data.jettonBalance).toBe(PLAYER_DGS);
  });

  test('demo#3 config parameters 21 and 25 give the fee prices of the sandbox config', async () => {
    const [param21, param25] = await Promise.all([api.getConfigParam(21), api.getConfigParam(25)]);

    expect(feePricesFromParams(Cell.fromBase64(param21), Cell.fromBase64(param25))).toEqual(feePricesOf(Cell.fromBase64(defaultConfig)));
  });

  test('demo#3 the block time is the wall-clock second of the request', async () => {
    const before = Math.floor(Date.now() / 1000) * 1000;

    const blockTime = await api.getBlockTime();

    expect(blockTime).toBeGreaterThanOrEqual(before);
    expect(blockTime).toBeLessThanOrEqual(Date.now());
  });

  test('demo#3 a sent v5r1 transfer gives a hash whose trace and transaction list hold the transaction of the wallet', async () => {
    const { contract } = player(0);
    const address = contract.address.toRawString();
    const boc = await signedTransfer(0, player(1).contract.address);

    const hash = await api.sendBoc(boc);
    const traced = await api.findTraceTransaction(hash, address);
    const listed = await api.getTransactions(address, 0n);

    expect(traced).not.toBeNull();
    expect(traced?.inMessageHash).toBe(hash);
    expect(traced?.exitCode).toBeNull();
    expect(listed.map((transaction) => transaction.hash)).toContain(traced?.hash ?? '');
    expect(await api.getWalletInformation(address)).toMatchObject({ seqno: 1, status: 'active' });
  });

  test('demo#3 the transaction list of a wallet is in ascending lt order and starts after the given lt', async () => {
    const address = player(3).contract.address.toRawString();
    const first = await api.sendBoc(await signedTransfer(3, player(0).contract.address));
    const second = await api.sendBoc(await signedTransfer(3, player(0).contract.address));

    const listed = await api.getTransactions(address, 0n);
    const sent = listed.filter(({ inMessageHash }) => inMessageHash === first || inMessageHash === second);
    const firstLt = sent[0]?.lt ?? 0n;
    const after = await api.getTransactions(address, firstLt);

    expect(sent.map(({ inMessageHash }) => inMessageHash)).toEqual([first, second]);
    expect(listed.every(({ lt }, index) => index === 0 || (listed[index - 1]?.lt ?? lt) < lt)).toBe(true);
    expect(after.map(({ inMessageHash }) => inMessageHash)).not.toContain(first);
    expect(after.map(({ inMessageHash }) => inMessageHash)).toContain(second);
    expect(after.every(({ lt }) => lt > firstLt)).toBe(true);
  });

  test('demo#3 a trace read with an unknown hash finds no transaction', async () => {
    const unknown = Buffer.alloc(32, 7).toString('base64');

    expect(await api.findTraceTransaction(unknown, adapter.lobbyAddress)).toBeNull();
  });

  test('demo#3 an external message that the wallet refuses gives TonApiError and changes no seqno', async () => {
    const address = player(2).contract.address.toRawString();
    const boc = await signedTransfer(2, player(3).contract.address);
    await api.sendBoc(boc);

    const resend = api.sendBoc(boc);

    await expect(resend).rejects.toBeInstanceOf(TonApiError);
    expect(await api.getWalletSeqno(address)).toBe(1);
  });
});
