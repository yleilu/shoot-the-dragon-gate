import { describe, expect, test } from 'bun:test';
import { REOPEN_MS } from './channel';
import { TABLE_A, lastSocket, openConsoleChannel, startTestnetChain } from './test-support';
import type { TestnetTestChain } from './test-support';

const ACTIVE = JSON.stringify({ kind: 'activity', state: 'active' });
const IDLE = JSON.stringify({ kind: 'activity', state: 'idle' });

const kindsOf = (sent: readonly string[]): readonly string[] => sent.map((text) => JSON.parse(text).kind);

/** Starts the chain and opens the console channel and the channel of table A. */
const startOpen = async (): Promise<TestnetTestChain> => {
  const testnet = await startTestnetChain();
  openConsoleChannel(testnet);
  lastSocket(testnet, `/tables/${TABLE_A}`).openWith();

  return testnet;
};

describe('testnet channels, activity reports', () => {
  test('architecture#13 at open, the console channel sends the hello and then the activity report', async () => {
    const testnet = await startOpen();
    const { sent } = lastSocket(testnet, '/console');

    expect(kindsOf(sent)).toEqual(['wallets', 'activity']);
    expect(sent[1]).toBe(ACTIVE);
  });

  test('architecture#13 at open, the table channel sends only the activity report', async () => {
    const testnet = await startOpen();

    expect(lastSocket(testnet, `/tables/${TABLE_A}`).sent).toEqual([ACTIVE]);
  });

  test('architecture#13 a change to idle while open sends one report on each channel', async () => {
    const testnet = await startOpen();

    testnet.activity.change('idle');

    expect(lastSocket(testnet, '/console').sent.slice(2)).toEqual([IDLE]);
    expect(lastSocket(testnet, `/tables/${TABLE_A}`).sent.slice(1)).toEqual([IDLE]);
  });

  test('architecture#13 a change to active after idle sends one active report on each channel', async () => {
    const testnet = await startOpen();

    testnet.activity.change('idle');
    testnet.activity.change('active');

    expect(lastSocket(testnet, '/console').sent.slice(2)).toEqual([IDLE, ACTIVE]);
    expect(lastSocket(testnet, `/tables/${TABLE_A}`).sent.slice(1)).toEqual([IDLE, ACTIVE]);
  });

  test('architecture#13 a change during the reopen wait sends nothing, and the next open sends idle', async () => {
    const testnet = await startOpen();
    const closedConsole = lastSocket(testnet, '/console');
    const closedTable = lastSocket(testnet, `/tables/${TABLE_A}`);
    closedConsole.closeWith(1006, '');
    closedTable.closeWith(1006, '');

    testnet.activity.change('idle');

    expect(closedConsole.sent).toEqual([closedConsole.sent[0] ?? '', ACTIVE]);
    expect(closedTable.sent).toEqual([ACTIVE]);

    testnet.time.advance(REOPEN_MS);
    lastSocket(testnet, '/console').openWith();
    lastSocket(testnet, `/tables/${TABLE_A}`).openWith();

    expect(kindsOf(lastSocket(testnet, '/console').sent)).toEqual(['wallets', 'activity']);
    expect(lastSocket(testnet, '/console').sent[1]).toBe(IDLE);
    expect(lastSocket(testnet, `/tables/${TABLE_A}`).sent).toEqual([IDLE]);
  });
});
