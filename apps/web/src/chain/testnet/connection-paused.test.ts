import { describe, expect, test } from 'bun:test';
import { isMuted, isOffline } from '../../game/channel';
import { REOPEN_MS } from './channel';
import { START_MS, TABLE_A, consoleMessage, lastSocket, openConsoleChannel, startTestnetChain, stateMessage } from './test-support';
import type { TestnetTestChain } from './test-support';

const START_SECONDS = START_MS / 1e3;

/** Starts the chain, opens both channels and sends one console message and one state message. */
const startLive = async (): Promise<TestnetTestChain> => {
  const testnet = await startTestnetChain();
  openConsoleChannel(testnet);
  const table = lastSocket(testnet, `/tables/${TABLE_A}`);
  table.openWith();
  table.receive(stateMessage());

  return testnet;
};

const tableChannel = ({ chain }: TestnetTestChain) => chain.snapshot().tableChannels.get(TABLE_A);
const consoleChannel = ({ chain }: TestnetTestChain) => chain.snapshot().consoleChannel;

describe('testnet chain connection, paused channels', () => {
  test('architecture#13 an active page gives live channels that are not paused', async () => {
    const testnet = await startLive();

    expect(tableChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS, paused: false });
    expect(consoleChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS, paused: false });
  });

  test('architecture#13 a change to idle pauses both channels', async () => {
    const testnet = await startLive();

    testnet.activity.change('idle');

    expect(tableChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS, paused: true });
    expect(consoleChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS, paused: true });
  });

  test('architecture#13 a message while idle keeps the channel paused', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');

    lastSocket(testnet, `/tables/${TABLE_A}`).receive(stateMessage({ blockTime: START_MS + 2_000 }));
    lastSocket(testnet, '/console').receive(consoleMessage({ blockTime: START_MS + 5_000 }));

    expect(tableChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS + 2, paused: true });
    expect(consoleChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS + 5, paused: true });
  });

  test('architecture#13 after a change to active, each channel stays paused until its next message', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');

    testnet.activity.change('active');

    expect(tableChannel(testnet)?.paused).toBe(true);
    expect(consoleChannel(testnet)?.paused).toBe(true);

    lastSocket(testnet, `/tables/${TABLE_A}`).receive(stateMessage({ blockTime: START_MS + 2_000 }));

    expect(tableChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS + 2, paused: false });
    expect(consoleChannel(testnet)?.paused).toBe(true);

    lastSocket(testnet, '/console').receive(consoleMessage({ blockTime: START_MS + 5_000 }));

    expect(consoleChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS + 5, paused: false });
  });

  test('architecture#13 a hidden tab before the first message gives paused channels with no update yet', async () => {
    const testnet = await startTestnetChain();
    lastSocket(testnet, '/console').openWith();
    testnet.activity.change('idle');

    expect(consoleChannel(testnet)).toEqual({ live: true, lastUpdate: null, paused: true });

    lastSocket(testnet, '/console').receive(consoleMessage());
    lastSocket(testnet, `/tables/${TABLE_A}`).openWith();

    expect(tableChannel(testnet)).toEqual({ live: true, lastUpdate: null, paused: true });
  });

  test('architecture#13 an active page before the first message gives no channel state', async () => {
    const testnet = await startTestnetChain();
    lastSocket(testnet, '/console').openWith();

    expect(consoleChannel(testnet)).toBeNull();
  });

  test('architecture#13 a close of a paused channel gives offline, not paused', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');

    lastSocket(testnet, `/tables/${TABLE_A}`).closeWith(1006, '');
    lastSocket(testnet, '/console').closeWith(1006, '');

    expect(tableChannel(testnet)).toEqual({ live: false, lastUpdate: START_SECONDS, paused: false });
    expect(consoleChannel(testnet)).toEqual({ live: false, lastUpdate: START_SECONDS, paused: false });
    expect(isOffline(tableChannel(testnet))).toBe(true);
    expect(isMuted(tableChannel(testnet))).toBe(true);
  });

  test('architecture#13 a reopen while idle gives a paused channel again', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');
    lastSocket(testnet, `/tables/${TABLE_A}`).closeWith(1006, '');
    testnet.time.advance(REOPEN_MS);

    lastSocket(testnet, `/tables/${TABLE_A}`).openWith();

    expect(tableChannel(testnet)).toEqual({ live: true, lastUpdate: START_SECONDS, paused: true });
  });
});

const maintainerState = ({ chain }: TestnetTestChain) => chain.snapshot().maintainer.state;

describe('testnet chain connection, the 10 s rule on a paused console channel', () => {
  test('demo#6 demo#12 a paused console channel gives no lost contact after 60 s, and the 10 s start again at the change to active', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');

    testnet.time.advance(60_000);
    expect(maintainerState(testnet)).toBe('ok');

    testnet.activity.change('active');
    testnet.time.advance(9_999);
    expect(maintainerState(testnet)).toBe('ok');
    testnet.time.advance(1);
    expect(maintainerState(testnet)).toBe('lost contact');
  });

  test('demo#6 demo#12 an active console channel gives lost contact 10 s after the last console message', async () => {
    const testnet = await startLive();

    testnet.time.advance(9_999);
    expect(maintainerState(testnet)).toBe('ok');
    testnet.time.advance(1);
    expect(maintainerState(testnet)).toBe('lost contact');
  });

  test('demo#6 demo#12 a console message while idle does not start the 10 s', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');

    lastSocket(testnet, '/console').receive(consoleMessage({ blockTime: START_MS + 5_000 }));
    testnet.time.advance(60_000);

    expect(maintainerState(testnet)).toBe('ok');
  });

  test('demo#6 demo#12 a reopen of the console channel while idle does not start the 10 s', async () => {
    const testnet = await startLive();
    testnet.activity.change('idle');
    lastSocket(testnet, '/console').closeWith(1006, '');
    testnet.time.advance(REOPEN_MS);

    lastSocket(testnet, '/console').openWith();
    testnet.time.advance(60_000);

    expect(consoleChannel(testnet)?.paused).toBe(true);
    expect(maintainerState(testnet)).toBe('ok');
  });
});
