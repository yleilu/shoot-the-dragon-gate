import { describe, expect, test } from 'bun:test';
import { Address, contractAddress } from '@ton/core';
import type { ConsoleMessage } from '@stdg/backend-api';
import {
  DEPOSIT_FORWARD_TON,
  DEPOSIT_TON,
  GameLobby,
  JettonWallet,
  contractCode,
  gameLobby,
  gameTable,
  jettonWallet,
  minTon,
} from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import type { PlayerResult } from '../types';
import { friendlyAddress, loadTestKeys } from './keys';
import { startSimulated } from '../simulated/start';
import { feePricesFromMessage, jettonWalletOf } from './sends';
import {
  FEE_PRICES,
  JETTON_MASTER,
  LOBBY,
  START_MS,
  TABLE_A,
  TABLE_B,
  helloAddresses,
  internalOf,
  lastSocket,
  openConsoleChannel,
  readSigned,
  startTestnetChain,
  stateMessage,
  tableState,
} from './test-support';
import type { TestnetTestChain } from './test-support';

const PRICES = feePricesFromMessage(FEE_PRICES);

/** Starts the connection with a console message that gives Alice the seqno 7, and a ready state of table A. */
const startWithSeqno7 = async (
  options: Parameters<typeof startTestnetChain>[0] & { readonly consoleOverrides?: Partial<ConsoleMessage> } = {},
): Promise<TestnetTestChain> => {
  const testnet = await startTestnetChain(options);
  openConsoleChannel(testnet, [TABLE_A], (entry, index) => (index === 0 ? { ...entry, seqno: 7 } : entry), options.consoleOverrides);
  const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
  socket.openWith();
  socket.receive(stateMessage({ table: tableState({ roundId: '3' }) }));

  return testnet;
};

const seqnos = ({ relayed }: TestnetTestChain): readonly number[] => relayed.map((boc) => readSigned(boc).seqno);

const opcodeOf = (boc: Parameters<typeof internalOf>[0]): number => internalOf(boc).body.beginParse().loadUint(32);

describe('testnet chain connection, sends', () => {
  test('demo#3 a console message with seqno 7 and a Join then a Leave give 2 signed BOCs with seqnos 7 and 8', async () => {
    const testnet = await startWithSeqno7();

    expect(await testnet.chain.join('Alice', TABLE_A)).toEqual({ ok: true, hash: '00' });
    expect(await testnet.chain.leave('Alice', TABLE_A)).toEqual({ ok: true, hash: '00' });

    expect(seqnos(testnet)).toEqual([7, 8]);
  });

  test('demo#3 after the expiry of the sent message, the next message uses the seqno of the console message', async () => {
    const testnet = await startWithSeqno7();
    await testnet.chain.join('Alice', TABLE_A);

    testnet.time.advance(60_001);
    await testnet.chain.leave('Alice', TABLE_A);

    expect(seqnos(testnet)).toEqual([7, 7]);
  });

  test('demo#3 a Join gives one signed BOC of the wallet of the player, with the Join and its minimum TON to the table', async () => {
    const testnet = await startWithSeqno7();
    const [alice = ''] = helloAddresses(testnet);

    await testnet.chain.join('Alice', TABLE_A);

    const [boc] = testnet.relayed;
    expect(testnet.relayed).toHaveLength(1);
    if (boc === undefined) {
      throw new Error('The relay got no BOC');
    }
    const { message } = readSigned(boc);
    expect(message.info.type === 'external-in' ? message.info.dest.toRawString() : null).toBe(alice);
    expect(internalOf(boc)).toMatchObject({ to: TABLE_A, value: minTon('Join', PRICES) });
    expect(opcodeOf(boc)).toBe(gameTable.Join.PREFIX);
  });

  test('demo#3 a Shoot, a Pass and a Withdraw carry their table messages', async () => {
    const testnet = await startWithSeqno7();

    await testnet.chain.shoot('Alice', TABLE_A, 2n * UNIT, 'high', 3n);
    // The Pass of a player row carries no round id, so the pending Shoot of the card does not refuse it.
    await testnet.chain.pass('Alice', TABLE_A);
    await testnet.chain.withdraw('Alice', TABLE_A, UNIT);

    const [shoot, pass, withdraw] = testnet.relayed.map((boc) => internalOf(boc));
    expect(shoot === undefined ? null : gameTable.Shoot.fromSlice(shoot.body.beginParse())).toEqual(
      gameTable.Shoot.create({ bet: 2n * UNIT, choice: gameTable.Choice.High }),
    );
    expect(pass === undefined ? null : pass.body.beginParse().loadUint(32)).toBe(gameTable.Pass.PREFIX);
    expect(withdraw === undefined ? null : gameTable.Withdraw.fromSlice(withdraw.body.beginParse())).toEqual(gameTable.Withdraw.create({ amount: UNIT }));
  });

  test('demo#3 a Deposit sends AskToTransfer to the jetton wallet of the player, with the table as recipient and the player wallet for the excesses', async () => {
    const testnet = await startWithSeqno7();
    const [alice = ''] = helloAddresses(testnet);
    const owner = Address.parse(alice);
    const expectedWallet = JettonWallet.fromStorage(
      { jettonBalance: 0n, ownerAddress: owner, minterAddress: Address.parse(JETTON_MASTER) },
      { overrideContractCode: contractCode('JettonWallet'), toShard: { fixedPrefixLength: 8, closeTo: owner } },
    ).address;

    await testnet.chain.deposit('Alice', TABLE_A, 5n * UNIT);

    const [boc] = testnet.relayed;
    if (boc === undefined) {
      throw new Error('The relay got no BOC');
    }
    const { to, value, body } = internalOf(boc);
    const transfer = jettonWallet.AskToTransfer.fromSlice(body.beginParse());
    expect({ to, value }).toEqual({ to: expectedWallet.toRawString(), value: DEPOSIT_TON });
    expect({
      jettonAmount: transfer.jettonAmount,
      recipient: transfer.transferRecipient.toRawString(),
      excesses: transfer.sendExcessesTo === null ? null : transfer.sendExcessesTo.toRawString(),
      forward: transfer.forwardTonAmount,
    }).toEqual({ jettonAmount: 5n * UNIT, recipient: TABLE_A, excesses: alice, forward: DEPOSIT_FORWARD_TON });
  });

  test('demo#8 a Join from a wallet with less TON than the message and the wallet fee gives C5 with the friendly address, and sends nothing', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet, [TABLE_A], (entry) => ({ ...entry, ton: '1000000' }));
    const [alice = ''] = helloAddresses(testnet);

    const result = await testnet.chain.join('Alice', TABLE_A);

    expect(result).toEqual({
      ok: false,
      code: 'C5',
      name: 'WalletTonLow',
      ton: 1_000_000n,
      messageTon: minTon('Join', PRICES),
      address: friendlyAddress(Address.parse(alice)),
    });
    expect(testnet.relayed).toHaveLength(0);
  });

  test('demo#8 a Shoot with the round id of an earlier screen gives C6 and sends nothing, and the round id of the last state sends', async () => {
    const testnet = await startWithSeqno7();

    const stale = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 2n);
    const current = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);

    expect(stale).toEqual({ ok: false, code: 'C6', name: 'StaleScreen', shown: 2n, round: 3n });
    expect(current).toEqual({ ok: true, hash: '00' });
    expect(testnet.relayed).toHaveLength(1);
  });

  test('demo#10 a second card action of the same table and round gets C6, and the relay gets one message', async () => {
    const testnet = await startWithSeqno7();

    const shoot = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);
    const pass = await testnet.chain.pass('Bob', TABLE_A, 3n);

    expect(shoot).toEqual({ ok: true, hash: '00' });
    expect(pass).toEqual({ ok: false, code: 'C6', name: 'StaleScreen', shown: 3n, round: 3n });
    expect(testnet.relayed).toHaveLength(1);
  });

  test('demo#10 a card action of the same round at a different table goes', async () => {
    const testnet = await startWithSeqno7();
    openConsoleChannel(testnet, [TABLE_A, TABLE_B], (entry, index) => (index === 0 ? { ...entry, seqno: 7 } : entry));
    const socketB = lastSocket(testnet, `/tables/${TABLE_B}`);
    socketB.openWith();
    socketB.receive(stateMessage({ table: tableState({ roundId: '3' }) }));

    await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);
    const other = await testnet.chain.pass('Bob', TABLE_B, 3n);

    expect(other).toEqual({ ok: true, hash: '00' });
    expect(testnet.relayed).toHaveLength(2);
  });

  test('demo#10 a card action of the same table and round goes again after the result of the first', async () => {
    const testnet = await startWithSeqno7();
    const first = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);
    const lastSocketA = lastSocket(testnet, `/tables/${TABLE_A}`);
    const settled = testnet.chain.settle(TABLE_A, first);
    lastSocketA.receive(stateMessage({ table: tableState({ roundId: '3' }), refused: [{ sender: helloAddresses(testnet)[0] ?? '', exitCode: 1302, hash: '00' }] }));
    await settled;

    const again = await testnet.chain.pass('Bob', TABLE_A, 3n);

    expect(again).toEqual({ ok: true, hash: '00' });
    expect(testnet.relayed).toHaveLength(2);
  });

  test('demo#10 a card action whose send fails leaves the table and round free', async () => {
    let refuse = true;
    const testnet = await startWithSeqno7({ relayAnswer: () => (refuse ? { ok: false, error: 'no' } : { ok: true, hash: '00' }) });

    const refused = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);
    refuse = false;
    const again = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);

    expect(refused).toMatchObject({ ok: false, code: 'R1' });
    expect(again).toEqual({ ok: true, hash: '00' });
  });

  test('demo#8 a message that the relay refuses gives R1 RelayRefused with the reason of the relay, and the next message uses the same seqno', async () => {
    let refuse = true;
    const testnet = await startWithSeqno7({ relayAnswer: () => (refuse ? { ok: false, error: 'the wallet does not have the code of wallet v5r1' } : { ok: true, hash: '00' }) });

    const refused = await testnet.chain.join('Alice', TABLE_A);
    refuse = false;
    const accepted = await testnet.chain.join('Alice', TABLE_A);

    expect(refused).toEqual({ ok: false, code: 'R1', name: 'RelayRefused', error: 'the wallet does not have the code of wallet v5r1' });
    expect(accepted).toEqual({ ok: true, hash: '00' });
    expect(seqnos(testnet)).toEqual([7, 7]);
  });

  test('demo#8 a relay request that fails gives R2 BackendUnreachable, and an open gets the same refusal', async () => {
    const testnet = await startWithSeqno7({ relayAnswer: () => 'unreachable' });

    expect(await testnet.chain.leave('Alice', TABLE_A)).toEqual({ ok: false, code: 'R2', name: 'BackendUnreachable' });
    expect(await testnet.chain.openTable('Alice', { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 })).toEqual({
      ok: false,
      code: 'R2',
      name: 'BackendUnreachable',
    });
  });
});

describe('testnet chain connection, relay time limit', () => {
  const LIMIT_MS = 10_000;

  /** Lets the microtasks of the sends run. The fake time and the fake sockets settle in microtasks only. */
  const flush = (): Promise<void> => Bun.sleep(0);

  const outcome = async (sent: Promise<PlayerResult>): Promise<PlayerResult | 'pending'> => Promise.race([sent, flush().then(() => 'pending' as const)]);

  test('demo#12 a relay with no answer returns unreachable after 10 s, and not before', async () => {
    const testnet = await startWithSeqno7({ relayAnswer: () => 'never' });

    const sent = testnet.chain.leave('Alice', TABLE_A);
    await flush();
    testnet.time.advance(LIMIT_MS - 1);

    expect(await outcome(sent)).toBe('pending');
    testnet.time.advance(1);
    expect(await sent).toEqual({ ok: false, code: 'R2', name: 'BackendUnreachable' });
    expect(testnet.relayAborts()).toBe(1);
  });

  test('demo#12 a send behind a hung request goes after the limit', async () => {
    let count = 0;
    const testnet = await startWithSeqno7({
      relayAnswer: () => {
        count += 1;

        return count === 1 ? 'never' : { ok: true, hash: '00' };
      },
    });

    const hung = testnet.chain.leave('Alice', TABLE_A);
    const behind = testnet.chain.join('Bob', TABLE_A);
    await flush();
    testnet.time.advance(LIMIT_MS - 1);

    expect(await outcome(behind)).toBe('pending');
    expect(testnet.relayed).toHaveLength(1);
    testnet.time.advance(1);
    expect(await hung).toEqual({ ok: false, code: 'R2', name: 'BackendUnreachable' });
    expect(await behind).toEqual({ ok: true, hash: '00' });
    expect(testnet.relayed).toHaveLength(2);
  });

  test('demo#12 a request that answers before the limit keeps its answer, and its timer stops', async () => {
    const testnet = await startWithSeqno7();

    expect(await testnet.chain.leave('Alice', TABLE_A)).toEqual({ ok: true, hash: '00' });
    testnet.time.advance(LIMIT_MS);

    expect(testnet.relayAborts()).toBe(0);
  });

  test('demo#10 a card action whose send throws leaves the table and round free', async () => {
    const testnet = await startWithSeqno7();

    await expect(testnet.chain.shoot('Nobody', TABLE_A, UNIT, null, 3n)).rejects.toThrow('Unknown player Nobody');
    const again = await testnet.chain.shoot('Alice', TABLE_A, UNIT, null, 3n);

    expect(again).toEqual({ ok: true, hash: '00' });
  });
});

describe('testnet chain connection, wallet that is not active', () => {
  const initAddress = (boc: TestnetTestChain['relayed'][number]): string | null => {
    const { init } = readSigned(boc).message;

    return init === null || init === undefined ? null : contractAddress(0, init).toRawString();
  };

  test('demo#3 with console seqno 0, a Deposit and a Join before the next console message carry seqnos 0 and 1, each with the state init of the wallet', async () => {
    const testnet = await startTestnetChain();
    openConsoleChannel(testnet, [TABLE_A], (entry, index) => (index === 0 ? { ...entry, seqno: 0 } : entry));
    const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
    socket.openWith();
    socket.receive(stateMessage({ table: tableState({ roundId: '3' }) }));
    const alice = helloAddresses(testnet)[0];

    expect(await testnet.chain.deposit('Alice', TABLE_A, 10n * UNIT)).toEqual({ ok: true, hash: '00' });
    expect(await testnet.chain.join('Alice', TABLE_A)).toEqual({ ok: true, hash: '00' });

    expect(seqnos(testnet)).toEqual([0, 1]);
    expect(testnet.relayed.map(initAddress)).toEqual([alice, alice]);
  });

  test('demo#3 with console seqno 7, a message carries no state init', async () => {
    const testnet = await startWithSeqno7();

    await testnet.chain.join('Alice', TABLE_A);

    expect(testnet.relayed.map(initAddress)).toEqual([null]);
  });
});

describe('testnet chain connection, contract addresses', () => {
  // The open test of the lobby below sends to the lobby address of the console message too.
  test('architecture#4 a Deposit goes to the jetton wallet of the jetton master of the console message, with the hash of the relay', async () => {
    const otherMaster = `0:${'1'.repeat(64)}`;
    const testnet = await startWithSeqno7({ consoleOverrides: { jettonMaster: otherMaster } });
    const alice = Address.parse(helloAddresses(testnet)[0] ?? '');

    expect(await testnet.chain.deposit('Alice', TABLE_A, 10n * UNIT)).toEqual({ ok: true, hash: '00' });
    const [deposit] = testnet.relayed;
    if (deposit === undefined) {
      throw new Error('The relay got no Deposit');
    }

    expect(internalOf(deposit).to).toBe(jettonWalletOf(alice, Address.parse(otherMaster)).toRawString());
  });
});

describe('testnet chain connection, relay answer', () => {
  test('demo#8 a relay answer of an unknown shape gives R1 with that reason, and a known answer gives ok', async () => {
    const unknownShape = JSON.parse('{"status":"done"}');
    const odd = await startWithSeqno7({ relayAnswer: () => unknownShape });
    const known = await startWithSeqno7();

    expect(await odd.chain.join('Alice', TABLE_A)).toEqual({ ok: false, code: 'R1', name: 'RelayRefused', error: 'the relay gave an answer of an unknown shape' });
    expect(await known.chain.join('Alice', TABLE_A)).toEqual({ ok: true, hash: '00' });
  });
});

describe('testnet chain connection, connecting', () => {
  test('demo#8 the snapshot is connecting before the first console message, and not after it', async () => {
    const testnet = await startTestnetChain();
    const before = testnet.chain.snapshot().connecting;
    testnet.time.advance(10_000);
    const afterLostContact = testnet.chain.snapshot().connecting;

    openConsoleChannel(testnet);

    expect({ before, afterLostContact, after: testnet.chain.snapshot().connecting }).toEqual({ before: true, afterLostContact: true, after: false });
  });
});

describe('testnet jetton wallet address', () => {
  test('demo#3 the jetton wallet address of a player equals the address that the jetton master gives', async () => {
    const world = await startSimulated({ nowSeconds: START_MS / 1e3 });

    const checks = await Promise.all(
      world.players.map(async ({ name, wallet }) => ({
        name,
        same: jettonWalletOf(wallet.address, world.minter.address).equals(await world.minter.getWalletAddress(wallet.address)),
      })),
    );

    expect(checks.every(({ same }) => same)).toBe(true);
    expect(jettonWalletOf(world.operator.address, world.minter.address).equals(jettonWalletOf(world.maintainer.address, world.minter.address))).toBe(false);
  });
});

describe('testnet chain connection, open', () => {
  const PARAMS = { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 } as const;

  /** Sends an open from Alice, waits for the publish of the sent open and gives its query id from the relayed OpenTable. */
  const sendOpen = async (testnet: TestnetTestChain) => {
    const published = new Promise<void>((resolve) => {
      const stop = testnet.chain.subscribe(() => {
        stop();
        resolve();
      });
    });
    const settled = testnet.chain.openTable('Alice', PARAMS);
    await published;
    const boc = testnet.relayed.at(-1);
    if (boc === undefined) {
      throw new Error('The relay got no open');
    }

    return { settled, boc, queryId: gameLobby.OpenTable.fromSlice(internalOf(boc).body.beginParse()).queryId };
  };

  const consoleWith = (testnet: TestnetTestChain, openResults: Parameters<typeof openConsoleChannel>[3]): void => {
    openConsoleChannel(testnet, [TABLE_A], undefined, openResults);
  };

  test('demo#3 an open sends OpenTable with the params and the open minimum to the lobby, and an opened result gives the table', async () => {
    const testnet = await startTestnetChain();
    consoleWith(testnet, {});

    const { settled, boc, queryId } = await sendOpen(testnet);
    consoleWith(testnet, { openResults: [{ kind: 'accepted', queryId: String(queryId), openedAt: START_MS }] });
    const pending = testnet.chain.snapshot().pendingOpen;
    consoleWith(testnet, { openResults: [{ kind: 'opened', queryId: String(queryId), table: TABLE_A }] });

    const { body, to, value } = internalOf(boc);
    expect({ to, value }).toEqual({ to: LOBBY, value: minTon('OpenTable', PRICES) });
    expect(body.equals(GameLobby.createCellOfOpenTable({ queryId, params: gameLobby.TableParams.create({ blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n }) }))).toBe(true);
    expect(pending).toEqual({ queryId, openedAt: START_MS / 1e3, expiresAt: START_MS / 1e3 + 86400 });
    expect(await settled).toEqual({ queryId, opener: 'Alice', params: PARAMS, result: { ok: true, table: TABLE_A } });
    expect(testnet.chain.snapshot().openLog).toHaveLength(1);
    expect(testnet.chain.snapshot().pendingOpen).toBeNull();
  });

  test('demo#8 a refused open gives the exit code of the lobby, and a bounce with no exit code gives the bounce with no code', async () => {
    const testnet = await startTestnetChain();
    consoleWith(testnet, {});

    const refused = await sendOpen(testnet);
    consoleWith(testnet, { openResults: [{ kind: 'refused', queryId: String(refused.queryId), exitCode: 1001 }] });
    testnet.time.advance(1);
    const bounced = await sendOpen(testnet);
    consoleWith(testnet, { openResults: [{ kind: 'bounced', queryId: String(bounced.queryId), exitCode: null }] });

    expect((await refused.settled)).toMatchObject({ result: { ok: false, exitCode: 1001, name: 'MinPlayers' } });
    expect((await bounced.settled)).toMatchObject({ result: { ok: false, exitCode: null, name: 'TableDeployBounced' } });
  });

  test('demo#8 an accepted open with no result settles with C8 OpenNoReply after its expiry time, not before', async () => {
    const testnet = await startTestnetChain();
    consoleWith(testnet, {});
    const { settled, queryId } = await sendOpen(testnet);
    consoleWith(testnet, { openResults: [{ kind: 'accepted', queryId: String(queryId), openedAt: START_MS }], blockTime: START_MS });

    testnet.time.advance(86_400_000);
    expect(testnet.chain.snapshot()).toMatchObject({ openLog: [], pendingOpen: { queryId } });
    testnet.time.advance(1_000);

    expect(testnet.chain.snapshot().pendingOpen).toBeNull();
    expect(await settled).toMatchObject({ result: { ok: false, code: 'C8', name: 'OpenNoReply', expiry: START_MS / 1e3 + 86400 } });
  });

  test('demo#8 an open with no lobby transaction ends with R3 at the message expiry plus 10 s', async () => {
    const testnet = await startTestnetChain();
    consoleWith(testnet, {});
    const { settled, queryId } = await sendOpen(testnet);
    const messageExpiry = START_MS / 1e3 + 60;

    const pending = testnet.chain.snapshot().pendingOpen;
    testnet.time.advance(69_000);
    const before = testnet.chain.snapshot();
    testnet.time.advance(1_000);

    expect(pending).toEqual({ queryId, openedAt: null, expiresAt: messageExpiry + 10 });
    expect(before).toMatchObject({ openLog: [], pendingOpen: { queryId } });
    expect(testnet.chain.snapshot().pendingOpen).toBeNull();
    expect(await settled).toMatchObject({ result: { ok: false, code: 'R3', name: 'MessageExpired', expiry: messageExpiry } });
  });

  test('demo#8 an open with no lobby transaction ends at the message expiry plus 10 s on the browser clock, also when the chain time trails it', async () => {
    const testnet = await startTestnetChain();
    consoleWith(testnet, { blockTime: START_MS - 6_000 });
    const { settled } = await sendOpen(testnet);

    testnet.time.advance(69_999);
    const before = testnet.chain.snapshot();
    testnet.time.advance(1);

    expect(before.chainTime).toBeLessThan(START_MS + 70_000 - 6_000 + 1);
    expect(before.pendingOpen).not.toBeNull();
    expect(testnet.chain.snapshot().pendingOpen).toBeNull();
    expect(await settled).toMatchObject({ result: { ok: false, code: 'R3', name: 'MessageExpired' } });
  });
});

describe('testnet chain connection, test keys', () => {
  test('demo#1 the wallets come from the keys in the storage, and a second start with the same storage gives the same addresses', async () => {
    const first = await startTestnetChain();
    const second = await startTestnetChain({ storage: first.storage });

    const keys = loadTestKeys(first.storage);

    expect(keys === null || keys === 'unreadable' ? null : keys.wallets.map(({ address }) => address.toRawString())).toEqual(
      first.chain.snapshot().players.map(({ address }) => address),
    );
    expect(second.chain.snapshot().players.map(({ address }) => address)).toEqual(first.chain.snapshot().players.map(({ address }) => address));
    expect(first.chain.testKeys).toMatchObject({ unreadable: false });
  });

  test('demo#1 unreadable keys give no wallets and the report, and the clear removes the keys and reloads the page', async () => {
    const storage = (await startTestnetChain()).storage;
    storage.setItem('stdg.testKeys', 'not json');
    const testnet = await startTestnetChain({ storage });

    const { testKeys } = testnet.chain;
    if (testKeys === null) {
      throw new Error('Testnet mode has no test keys');
    }

    expect(testKeys.unreadable).toBe(true);
    expect(testKeys.exportText()).toBeNull();
    expect(testnet.chain.snapshot().players).toEqual([]);
    testKeys.clear();
    expect(storage.getItem('stdg.testKeys')).toBeNull();
    expect(testnet.reloads()).toBe(1);
  });

  test('demo#1 the export of readable keys holds the 5 wallets', async () => {
    const testnet = await startTestnetChain();
    const { testKeys } = testnet.chain;

    const text = testKeys === null ? null : testKeys.exportText();

    expect(text === null ? null : JSON.parse(text).wallets).toHaveLength(5);
  });
});
