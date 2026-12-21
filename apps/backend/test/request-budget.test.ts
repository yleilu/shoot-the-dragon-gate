// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BudgetSpentError, RequestBudget } from '../src/request-budget';
import { TonApi } from '../src/ton-api';
import { FAKE_START_MS, useFakeClock } from './fake-clock';
import { FAKE_API_KEY, useFakeTonApi } from './fake-ton-api';

// The request budget of one Durable Object: the most requests to the TON HTTP API in one 1 s step.

const BUDGET = 2;
const STEP_MS = 1_000;

const pacedApi = (budget: RequestBudget): TonApi =>
  new TonApi({ baseUrl: 'https://toncenter.test/api/v3', apiKey: FAKE_API_KEY, fetch: (...args) => fetch(...args), budget });

describe('request budget', () => {
  beforeEach(() => {
    useFakeClock(FAKE_START_MS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('architecture#4 a paced client sends the requests of its budget in one 1 s step and refuses the next one with no request', async () => {
    const fake = useFakeTonApi();
    const budget = new RequestBudget(BUDGET);
    const api = pacedApi(budget);
    await api.getBlockTime();
    await api.getBlockTime();
    const refused = await api.getBlockTime().catch((error: unknown) => error);

    expect(fake.requestCount).toBe(BUDGET);
    expect(refused).toBeInstanceOf(BudgetSpentError);
    expect(budget.retryAt()).toBe(FAKE_START_MS + STEP_MS);
  });

  test('architecture#4 a paced client sends again in the next 1 s step, and a step with no refusal asks for no retry', async () => {
    const fake = useFakeTonApi();
    const budget = new RequestBudget(BUDGET);
    const api = pacedApi(budget);
    await api.getBlockTime();
    await api.getBlockTime();
    vi.setSystemTime(FAKE_START_MS + STEP_MS);
    await api.getBlockTime();

    expect(fake.requestCount).toBe(BUDGET + 1);
    expect(budget.retryAt()).toBeNull();
  });

  test('architecture#4 an unpaced view counts its requests in the budget and never refuses one', async () => {
    const fake = useFakeTonApi();
    const budget = new RequestBudget(BUDGET);
    const api = pacedApi(budget);
    const unpaced = api.unpaced();
    await Promise.all([unpaced.getBlockTime(), unpaced.getBlockTime(), unpaced.getBlockTime()]);
    const refused = await api.getBlockTime().catch((error: unknown) => error);

    expect(fake.requestCount).toBe(3);
    expect(refused).toBeInstanceOf(BudgetSpentError);
  });

  test('architecture#4 the second try after a 429 answer counts in the budget and is never refused', async () => {
    const fake = useFakeTonApi();
    fake.rateLimitNext('/api/v3/masterchainInfo', 1);
    const budget = new RequestBudget(1);

    expect(await pacedApi(budget).getBlockTime()).toBe(fake.blockTimeMs);
    expect(fake.requestCount).toBe(2);
    expect(budget.hasRoom()).toBe(false);
  });
});
