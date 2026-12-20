import { nowMs } from './clock';
import { feePricesMessageOf } from './reads';
import type { FeePricesMessage } from '@stdg/backend-api';
import type { FeePrices } from '@stdg/contracts-ts/src/fees';
import type { TonApi } from './ton-api';

/** Each fee price parameter is read at most one time each 60 s (architecture.md, *State message*). */
export const FEE_PRICE_MAX_AGE_MS = 60_000;

// Config parameters 21 and 25. The cache keeps each parameter apart, so a budget can spread their reads.
const FEE_PARAMS = [21, 25] as const;

const storageKeyOf = (index: number): string => `feeParam${index}`;

interface CachedParam {
  /** The parameter cell as a base64 BOC. */
  readonly cell: string;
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
   * Gives the fee prices with no wait for the request budget. It reads a parameter only when the cache
   * does not hold it: the budget counts that read and never refuses it. A cached parameter comes from
   * the cache at each age. `refresh` reads the old parameters.
   *
   * @returns The fee prices, each value as decimal text.
   */
  async get(): Promise<FeePricesMessage> {
    const cells: string[] = [];
    for (const index of FEE_PARAMS) {
      const cached = await this.storage.get<CachedParam>(storageKeyOf(index));
      cells.push(cached === undefined ? await this.read(index, this.api.unpaced()) : cached.cell);
    }

    const [param21 = '', param25 = ''] = cells;

    return feePricesMessageOf(param21, param25);
  }

  /**
   * Reads each parameter whose last read is 60 s old or older, one after the other, while the request
   * budget has room. A parameter with no room stays old.
   *
   * @returns True when no parameter is 60 s old or older.
   */
  async refresh(): Promise<boolean> {
    for (const index of FEE_PARAMS) {
      const cached = await this.storage.get<CachedParam>(storageKeyOf(index));
      if (cached !== undefined && nowMs() - cached.readAtMs < FEE_PRICE_MAX_AGE_MS) {
        continue;
      }
      if (!this.api.hasRoom()) {
        return false;
      }

      await this.read(index, this.api);
    }

    return true;
  }

  /** True when the cache holds a parameter whose last read is 60 s old or older, so `refresh` reads it. */
  async isOld(): Promise<boolean> {
    const now = nowMs();
    const cached = await Promise.all(FEE_PARAMS.map((index) => this.storage.get<CachedParam>(storageKeyOf(index))));

    return cached.some((param) => param !== undefined && now - param.readAtMs >= FEE_PRICE_MAX_AGE_MS);
  }

  private async read(index: number, api: TonApi): Promise<string> {
    const readAtMs = nowMs();
    const cell = await api.getConfigParam(index);
    await this.storage.put(storageKeyOf(index), { cell, readAtMs } satisfies CachedParam);

    return cell;
  }
}

/**
 * Gives the fee prices of a state message as numbers, for `minTon` of `@stdg/contracts-ts`.
 *
 * @param message - The fee prices, each value as decimal text.
 * @returns The same fee prices as bigints.
 */
export const feePricesOfMessage = ({ gas, forward }: FeePricesMessage): FeePrices => ({
  gas: { flatGasLimit: BigInt(gas.flatGasLimit), flatGasPrice: BigInt(gas.flatGasPrice), gasPrice: BigInt(gas.gasPrice) },
  forward: { lumpPrice: BigInt(forward.lumpPrice), bitPrice: BigInt(forward.bitPrice), cellPrice: BigInt(forward.cellPrice) }
});
