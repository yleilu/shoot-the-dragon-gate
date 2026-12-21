// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { reset } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { relayBoc } from '../src/relay';
import { WALLET_OBJECT_NAME } from '../src/wallet-object';
import { connectConsole, consoleStub, MAINTAINER, setConsoleChain, tableAt } from './console-fixtures';
import { advanceBy, FAKE_START_MS, useFakeClock } from './fake-clock';
import { EMPTY_TABLE, setTableGetters } from './fake-table';
import { useFakeTonApi } from './fake-ton-api';
import { setActiveWallet, signedBocOf } from './player-wallet';
import { depsOf, join, PLAYER } from './relay-fixtures';
import { addressOf, closeSockets, openTableSocket } from './sockets';
import type { FakeTableState } from './fake-table';
import type { FakeTonApi } from './fake-ton-api';

// The request rate of the backend to the TON HTTP API (architecture.md, *TON HTTP API*, *Request
// rate*): the demo load against the toncenter limit of 10 requests each second.

const STEP_MS = 1_000;
const WINDOW_STEPS = 60;
const TONCENTER_LIMIT_PER_S = 10;
const TABLES = [tableAt(0), tableAt(1)] as const;
// A turn deadline 10 s after the start, so the table sends one Timeout inside the window.
const DEADLINE_MS = FAKE_START_MS + 10_000;
const SEARCH_PATH = '/api/v3/traces';
// A relayed message gets a search each 3 s until 10 s after its expiry time, 70 s after the relay. The
// window of 60 s holds the searches at 3, 6, … 60 s.
const SEARCHES_IN_WINDOW = 20;
const PLAYER_ON_TURN = addressOf(0xa1);
const turnState: FakeTableState = {
  ...EMPTY_TABLE,
  seats: [{ seatKey: 1, player: PLAYER_ON_TURN, timeoutCount: 0 }],
  roundId: 3n,
  turn: { player: PLAYER_ON_TURN, gate1: 4, gate2: 9, deadlineS: DEADLINE_MS / 1000 }
};

const stubs = () => [
  ...TABLES.map((table) => exports.TableObject.getByName(table.toRawString())),
  consoleStub(),
  exports.WalletObject.getByName(WALLET_OBJECT_NAME)
];

/** The requests of one window of 60 s: the count of each 1 s step and the count of each path. */
interface WindowCounts {
  readonly perStep: readonly number[];
  readonly perPath: Readonly<Record<string, number>>;
}

// Moves the fake clock 1 s at a time for 60 s, and counts the requests of each step and of each path.
const measureWindow = async (fake: FakeTonApi): Promise<WindowCounts> => {
  const from = fake.requests.length;
  const perStep: number[] = [];
  for (let step = 0; step < WINDOW_STEPS; step += 1) {
    const before = fake.requests.length;
    await advanceBy(STEP_MS, stubs());
    perStep.push(fake.requests.length - before);
  }

  const perPath = fake.requests.slice(from).reduce<Record<string, number>>((counts, { path }) => {
    counts[path] = (counts[path] ?? 0) + 1;

    return counts;
  }, {});

  return { perStep, perPath };
};

const totalOf = ({ perStep }: WindowCounts): number => perStep.reduce((sum, count) => sum + count, 0);

describe('request rate', () => {
  let fake: FakeTonApi;

  // Connects one browser to each of the 2 tables and opens one console channel.
  const connectDemo = async (): Promise<void> => {
    for (const table of TABLES) {
      const socket = await openTableSocket(table);
      await socket.next();
      await socket.next();
    }
    await connectConsole();
  };

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    useFakeClock(FAKE_START_MS);
    fake.blockTimeMs = FAKE_START_MS;
    fake.seqnos.set(MAINTAINER, 0);
    setConsoleChain(fake, { nextIndex: 2, open: [0, 1] });
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('architecture#4 with 2 tables with a connected browser and one open console channel the fake TON HTTP API gets fewer than 600 requests in 60 s and at most 10 in each 1 s step', async () => {
    await connectDemo();
    const counts = await measureWindow(fake);

    expect(totalOf(counts)).toBeLessThan(WINDOW_STEPS * TONCENTER_LIMIT_PER_S);
    expect(Math.max(...counts.perStep)).toBeLessThanOrEqual(TONCENTER_LIMIT_PER_S);
  });

  test('architecture#4 with the demo load and one relayed message that never reaches its table the fake TON HTTP API gets fewer than 600 requests in 60 s and at most 10 in each 1 s step', async () => {
    setActiveWallet(fake, PLAYER.address, PLAYER.init);
    await connectDemo();
    const { ok } = await relayBoc({ boc: signedBocOf(PLAYER, [join(TABLES[0])]) }, depsOf([TABLES[0]]));
    const counts = await measureWindow(fake);

    expect(ok).toBe(true);
    expect(counts.perPath[SEARCH_PATH]).toBe(SEARCHES_IN_WINDOW);
    expect(totalOf(counts)).toBeLessThan(WINDOW_STEPS * TONCENTER_LIMIT_PER_S);
    expect(Math.max(...counts.perStep)).toBeLessThanOrEqual(TONCENTER_LIMIT_PER_S);
  });

  test('architecture#4 with the demo load and one Timeout in flight the fake TON HTTP API gets fewer than 600 requests in 60 s and at most 10 in each 1 s step', async () => {
    setTableGetters(fake, TABLES[0].toRawString(), turnState);
    fake.blockTimeMs = DEADLINE_MS;
    await connectDemo();
    const counts = await measureWindow(fake);

    expect(fake.sentBocs).toHaveLength(1);
    expect(counts.perPath[SEARCH_PATH]).toBeGreaterThan(0);
    expect(totalOf(counts)).toBeLessThan(WINDOW_STEPS * TONCENTER_LIMIT_PER_S);
    expect(Math.max(...counts.perStep)).toBeLessThanOrEqual(TONCENTER_LIMIT_PER_S);
  });
});
