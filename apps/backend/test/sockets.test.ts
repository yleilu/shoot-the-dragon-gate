// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { reset } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { connectConsole, setConsoleChain } from './console-fixtures';
import { FAKE_START_MS, useFakeClock } from './fake-clock';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf, closeSockets, openTableSocket, reportActivity } from './sockets';

const TABLE = addressOf(0x31);

// A spy on `send` sees the frames of both sides. The server frames have other kinds, so the helper keeps these two.
const CLIENT_KINDS = ['wallets', 'activity'];
const sentFrames = () => vi.spyOn(WebSocket.prototype, 'send');
const kindsOf = (send: ReturnType<typeof sentFrames>): string[] =>
  send.mock.calls
    .map(([frame]) => JSON.parse(String(frame)) as { kind: string; state?: string })
    .filter(({ kind }) => CLIENT_KINDS.includes(kind))
    .map(({ kind, state }) => `${kind}:${state ?? ''}`);

describe('test socket helpers', () => {
  beforeEach(async () => {
    await reset();
    const fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    setTableGetters(fake, TABLE.toRawString(), EMPTY_TABLE);
    setConsoleChain(fake, { nextIndex: 0, open: [] });
  });

  afterEach(() => {
    closeSockets();
    vi.restoreAllMocks();
  });

  test('architecture#13 openTableSocket sends an active report at once by default', async () => {
    const send = sentFrames();
    await openTableSocket(TABLE);

    expect(kindsOf(send)).toEqual(['activity:active']);
  });

  test('architecture#13 openTableSocket with activity idle sends an idle report, and with none sends nothing', async () => {
    const send = sentFrames();
    await openTableSocket(TABLE, { activity: 'idle' });
    await openTableSocket(TABLE, { activity: 'none' });

    expect(kindsOf(send)).toEqual(['activity:idle']);
  });

  test('architecture#13 reportActivity sends one report of the given state', async () => {
    const socket = await openTableSocket(TABLE, { activity: 'none' });
    const send = sentFrames();
    reportActivity(socket, 'idle');

    expect(kindsOf(send)).toEqual(['activity:idle']);
  });

  test('architecture#13 connectConsole sends its hello, then an active report', async () => {
    const send = sentFrames();
    await connectConsole();

    expect(kindsOf(send)).toEqual(['wallets:', 'activity:active']);
  });
});
