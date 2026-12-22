import { listDurableObjectIds } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, test } from 'vitest';
import { BACKEND_VERSION } from '../src/version';
import { useFakeTonApi } from './fake-ton-api';
import { addressOf, closeSockets, openTableSocket } from './sockets';

// This file has its own Durable Object storage, so the list of table objects starts empty.
const NOT_READY_TABLE = addressOf(2);
const READY_TABLE = addressOf(3);

const tableObjectIds = async (): Promise<string[]> =>
  (await listDurableObjectIds(env.TABLES)).map((id) => id.toString());

describe('table that is not ready', () => {
  afterEach(() => {
    closeSockets();
  });

  test('architecture#4 a table WebSocket to a table that is not ready closes with 4000 after a state with a null version, and with 4001 when the version read fails', async () => {
    const fake = useFakeTonApi();
    fake.setTableVersion(NOT_READY_TABLE.toRawString(), [0, 0, 0]);
    fake.setTableVersion(READY_TABLE.toRawString(), [0, 1, 0]);

    const socket = await openTableSocket(NOT_READY_TABLE);

    expect(await socket.next()).toEqual({ kind: 'hello', version: BACKEND_VERSION });
    expect(await socket.next()).toEqual({
      kind: 'state',
      table: null,
      tableStatus: 'notReady',
      config: null,
      version: null,
      blockTime: fake.blockTimeMs,
      feePrices: {
        gas: { flatGasLimit: '100', flatGasPrice: '6667', gasPrice: '4369067' },
        forward: { lumpPrice: '66667', bitPrice: '4369067', cellPrice: '436906667' }
      },
      events: [],
      refused: [],
      maintainer: { lastTimeout: null, timeoutFailing: null },
      prediction: null,
      removedPredictions: []
    });
    expect(await socket.closed).toEqual({ code: 4000, reason: 'notReady' });
    expect(await tableObjectIds()).toEqual([]);

    // The list shows a table object: a ready table gets one.
    await (await openTableSocket(READY_TABLE)).next();

    expect(await tableObjectIds()).toEqual([env.TABLES.idFromName(READY_TABLE.toRawString()).toString()]);

    // A table with no get_version result: the version read fails.
    const unreadable = await openTableSocket(addressOf(9));

    expect(await unreadable.next()).toEqual({ kind: 'hello', version: BACKEND_VERSION });
    expect(await unreadable.closed).toEqual({ code: 4001, reason: 'readFailed' });
  });
});
