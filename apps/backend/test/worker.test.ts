import { listDurableObjectIds, reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import versionFile from '../../../version.json';
import { nowMs } from '../src/clock';
import { BACKEND_VERSION } from '../src/version';
import { advanceTo, FAKE_START_MS, useFakeClock } from './fake-clock';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf, closeSockets, openSocket, openTableSocket } from './sockets';
import type { FakeTonApi } from './fake-ton-api';

const READY_TABLE = addressOf(1);

describe('backend Worker', () => {
  let fake: FakeTonApi;

  beforeEach(async () => {
    await reset();
    fake = useFakeTonApi();
    fake.setTableVersion(READY_TABLE.toRawString(), [0, 1, 0]);
  });

  afterEach(() => {
    closeSockets();
    vi.useRealTimers();
  });

  test('versioning#3 the first message of a table WebSocket holds the backend version', async () => {
    const socket = await openTableSocket(READY_TABLE);

    expect(BACKEND_VERSION).toBe(versionFile.version);
    expect(await socket.next()).toEqual({ kind: 'hello', version: BACKEND_VERSION });
  });

  test('architecture#4 the Worker routes a table WebSocket to the table object of that address', async () => {
    const socket = await openTableSocket(READY_TABLE);
    await socket.next();
    const ids = await listDurableObjectIds(env.TABLES);

    expect(ids.map((id) => id.toString())).toEqual([env.TABLES.idFromName(READY_TABLE.toRawString()).toString()]);
  });

  test('architecture#4 when the Worker cannot read the version of a table, the browser gets the hello and a close with the code 4001 readFailed', async () => {
    const socket = await openTableSocket(addressOf(9));

    expect(await socket.next()).toEqual({ kind: 'hello', version: BACKEND_VERSION });
    expect(await socket.closed).toEqual({ code: 4001, reason: 'readFailed' });
  });

  test('architecture#4 the Worker routes the console channel to the console object', async () => {
    const response = await exports.default.fetch('https://backend.test/console', { headers: { Upgrade: 'websocket' } });
    await response.text();
    const ids = await listDurableObjectIds(env.CONSOLE);

    expect(ids.map((id) => id.toString())).toEqual([env.CONSOLE.idFromName('console').toString()]);
  });

  test('architecture#4 the Worker refuses a table request that is no WebSocket or has no valid address', async () => {
    const plain = await exports.default.fetch(`https://backend.test/tables/${READY_TABLE.toString()}`);
    const badAddress = await openSocket('/tables/not-an-address').catch((error: unknown) => String(error));
    const unknown = await exports.default.fetch('https://backend.test/nothing');

    expect({ status: plain.status, body: await plain.text() }).toEqual({ status: 426, body: 'Expected a WebSocket' });
    expect(badAddress).toContain('status 400');
    expect({ status: unknown.status, body: await unknown.text() }).toEqual({ status: 404, body: 'Not found' });
    expect(fake.requestCount).toBe(0);
  });

  test('architecture#4 the fake clock moves Date.now() inside a table object, and advanceTo runs its due alarm', async () => {
    const startMs = FAKE_START_MS;
    useFakeClock(startMs);
    const stub = env.TABLES.getByName(READY_TABLE.toRawString());
    await runInDurableObject(stub, (_, state) => state.storage.setAlarm(nowMs() + 1_000));

    expect(await runInDurableObject(stub, () => nowMs())).toBe(startMs);
    expect(await advanceTo(startMs + 999, [stub])).toBe(0);
    expect(await runInDurableObject(stub, () => nowMs())).toBe(startMs + 999);
    expect(await advanceTo(startMs + 1_000, [stub])).toBe(1);
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeNull();
  });
});
