import { describe, expect, test } from 'bun:test';
import type { RelayResponse } from '@stdg/backend-api';
import type { PlayerResult } from '../types';
import { skippedTurn } from './fake-events';
import { START_MS, TABLE_A, helloAddresses, lastSocket, openConsoleChannel, startTestnetChain, stateMessage } from './test-support';
import type { FakeSocket, TestnetTestChain } from './test-support';

// demo.md *Reactions*, **Results of an accepted message in testnet mode**: the relay accepts a
// message before the chain applies it, so the result of an action comes later.

const EXPIRY_MS = 60_000;
const GRACE_MS = 10_000;

/** A fake relay that gives the hashes h1, h2, … to the accepted messages, in the order of the sends. */
const countingRelay = (): (() => RelayResponse) => {
  let count = 0;

  return () => {
    count += 1;

    return { ok: true, hash: `h${count}` };
  };
};

/** Starts the connection with a console message and an open WebSocket of table A. */
const startWithTable = async (): Promise<{ readonly testnet: TestnetTestChain; readonly socket: FakeSocket }> => {
  const testnet = await startTestnetChain({ relayAnswer: countingRelay() });
  openConsoleChannel(testnet);
  const socket = lastSocket(testnet, `/tables/${TABLE_A}`);
  socket.openWith();
  socket.receive(stateMessage());

  return { testnet, socket };
};

/**
 * Gives the settled result of `sent`, or `'pending'` while it waits. The fake time and the fake
 * sockets settle a result in microtasks only, so the next macrotask sees each result that can settle.
 */
const peek = async (sent: Promise<PlayerResult>): Promise<PlayerResult | 'pending'> => Promise.race([sent, Bun.sleep(0).then(() => 'pending' as const)]);

/** Sends a Join of `player` and gives the wait of `settle`, in an object: an async function flattens a returned promise. */
const settledJoin = async ({ chain }: TestnetTestChain, player = 'Alice'): Promise<{ readonly sent: Promise<PlayerResult> }> => ({
  sent: chain.settle(TABLE_A, await chain.join(player, TABLE_A)),
});

describe('testnet chain connection, results of an accepted message', () => {
  test('demo#8 an accepted Join waits until a state message holds an event with its relay hash, then gives ok', async () => {
    const { testnet, socket } = await startWithTable();
    const [alice = ''] = helloAddresses(testnet);
    const { sent } = await settledJoin(testnet);
    socket.receive(stateMessage({ events: [skippedTurn(10, alice)] }));
    expect(await peek(sent)).toBe('pending');

    socket.receive(stateMessage({ events: [{ ...skippedTurn(11, alice), hash: 'h1' }] }));

    expect(await sent).toEqual({ ok: true, hash: 'h1' });
  });

  test('demo#8 an accepted Join with a refused transaction of its relay hash gives the refusal, also after it leaves the last 10', async () => {
    const { testnet, socket } = await startWithTable();
    const [alice = ''] = helloAddresses(testnet);
    const accepted = await testnet.chain.join('Alice', TABLE_A);
    socket.receive(stateMessage({ refused: [{ sender: alice, exitCode: 1203, hash: 'h1' }] }));
    socket.receive(stateMessage({ refused: [] }));

    expect(await testnet.chain.settle(TABLE_A, accepted)).toEqual({ ok: false, exitCode: 1203, name: 'JoinBelowBlind' });
  });

  test('demo#8 R3 MessageExpired comes 10 s after the expiry time of the message, and an event that arrives in those 10 s ends the action with ok', async () => {
    const { testnet, socket } = await startWithTable();
    const [, bob = ''] = helloAddresses(testnet);
    const { sent: expiring } = await settledJoin(testnet);
    const { sent: late } = await settledJoin(testnet, 'Bob');

    testnet.time.advance(EXPIRY_MS + GRACE_MS / 2);
    socket.receive(stateMessage({ events: [{ ...skippedTurn(11, bob), hash: 'h2' }] }));
    expect(await late).toEqual({ ok: true, hash: 'h2' });
    testnet.time.advance(GRACE_MS / 2 - 1_000);
    expect(await peek(expiring)).toBe('pending');
    testnet.time.advance(1_000);

    expect(await expiring).toEqual({ ok: false, code: 'R3', name: 'MessageExpired', expiry: START_MS / 1_000 + EXPIRY_MS / 1_000 });
  });

  test('demo#8 a refused transaction that arrives in the 10 s after the expiry time ends the action with the refusal, and no R3 follows', async () => {
    const { testnet, socket } = await startWithTable();
    const [alice = ''] = helloAddresses(testnet);
    const { sent } = await settledJoin(testnet);

    testnet.time.advance(EXPIRY_MS + GRACE_MS / 2);
    expect(await peek(sent)).toBe('pending');
    socket.receive(stateMessage({ refused: [{ sender: alice, exitCode: 1203, hash: 'h1' }] }));
    testnet.time.advance(GRACE_MS);

    expect(await sent).toEqual({ ok: false, exitCode: 1203, name: 'JoinBelowBlind' });
  });

  test('demo#8 an accepted message settles one time: the connection keeps no expiry of it after its wait ends', async () => {
    const { testnet } = await startWithTable();
    const accepted = await testnet.chain.join('Alice', TABLE_A);
    const first = testnet.chain.settle(TABLE_A, accepted);
    testnet.time.advance(EXPIRY_MS + GRACE_MS);
    expect(await first).toMatchObject({ code: 'R3' });

    // With no expiry kept, a second settle knows no wait of the message and gives the result as it is.
    expect(await testnet.chain.settle(TABLE_A, accepted)).toBe(accepted);
  });

  test('demo#8 a result that is not an accepted message settles as it is', async () => {
    const { testnet } = await startWithTable();
    const refusal: PlayerResult = { ok: false, code: 'R2', name: 'BackendUnreachable' };

    expect(await testnet.chain.settle(TABLE_A, refusal)).toBe(refusal);
  });
});
