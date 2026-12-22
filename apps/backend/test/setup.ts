import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { network } from './network';

// Each request that no handler of the fake TON API takes. A test that makes one fails, so no test
// reaches the network.
const unhandled: string[] = [];

beforeAll(() => {
  network.configure({ onUnhandledFrame: 'error' });
  network.events.on('request:unhandled', ({ request }) => {
    unhandled.push(`${request.method} ${request.url}`);
  });
  network.enable();
});

beforeEach(() => {
  unhandled.length = 0;
});

afterEach(() => {
  network.resetHandlers();
  expect(unhandled).toEqual([]);
});

afterAll(() => {
  network.disable();
});
