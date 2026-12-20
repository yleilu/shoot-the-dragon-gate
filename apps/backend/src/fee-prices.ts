import { nowMs } from './clock';
import { readFeePrices } from './reads';
import type { FeePricesMessage } from '@stdg/backend-api';
import type { TonApi } from './ton-api';

/** The fee prices are read at most one time each 60 s (architecture.md, *State message*). */
export const FEE_PRICE_MAX_AGE_MS = 60_000;

const STORAGE_KEY = 'feePrices';

interface CachedFeePrices {
  readonly prices: FeePricesMessage;
  readonly readAtMs: number;
}

/**
 * Keeps the last fee prices of the basechain (config parameters 21 and 25) in the storage of a
 * Durable Object. So the cache stays when the object leaves memory.
 */
export class FeePriceCache {
  private readonly storage: DurableObjectStorage;
  private readonly api: TonApi;

  /**
   * @param storage - The storage of the Durable Object that owns the cache.
   * @param api - The TON HTTP API client.
   */
  constructor(storage: DurableObjectStorage, api: TonApi) {
    this.storage = storage;
    this.api = api;
  }

  /**
   * Gives the fee prices. It reads them from the chain only when the last read is 60 s old or older.
   *
   * @returns The fee prices, each value as decimal text.
   */
  async get(): Promise<FeePricesMessage> {
    const now = nowMs();
    const cached = await this.storage.get<CachedFeePrices>(STORAGE_KEY);
    if (cached !== undefined && now - cached.readAtMs < FEE_PRICE_MAX_AGE_MS) {
      return cached.prices;
    }

    const prices = await readFeePrices(this.api);
    await this.storage.put(STORAGE_KEY, { prices, readAtMs: now } satisfies CachedFeePrices);

    return prices;
  }
}
