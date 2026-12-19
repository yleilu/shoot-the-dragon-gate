import { beginCell } from '@ton/core';
import { MIN_TON_SET_NEXT_CARDS, testGameTable } from '@stdg/contracts-ts';
import type { SerialRunner } from '../serial';
import type { ActionResult } from '../types';
import type { SimulatedWorld } from './start';
import type { TableRegistry } from './tables';

export interface NextCardsContext {
  readonly world: SimulatedWorld;
  readonly tables: TableRegistry;
  readonly run: SerialRunner;
  /** Reads the getters and gives the new snapshot to the listeners. */
  readonly publish: () => Promise<void>;
}

const VALUE_BITS = 6;
const QUEUE_BITS = 192;

/** The 192 bits of `NextCards.values`: 6 bits for each card value, the first card in the highest bits. */
const packValues = (values: readonly number[]): bigint =>
  values.reduce<bigint>(
    (packed, value, index) => packed | (BigInt(value) << BigInt(QUEUE_BITS - VALUE_BITS * (index + 1))),
    0n,
  );

/**
 * Creates `setNextCards` of the test controls. It sends `SetNextCards` from `operator` with
 * `MIN_TON_SET_NEXT_CARDS` on the serial runner and logs it with its cards. When the table accepts
 * it, the queue copy becomes `values` (`demo.md` *Queue copy*, step 1).
 *
 * @param context - The world, the table registry, the serial runner and the publish step.
 */
export const createSetNextCards =
  (context: NextCardsContext): ((table: string, values: readonly number[]) => Promise<ActionResult>) =>
  (table, values) => {
    const { world, tables, run, publish } = context;

    return run(async () => {
      const contract = tables.contract(table);
      const nextCards = testGameTable.NextCards.create({
        count: BigInt(values.length),
        values: beginCell().storeUint(packValues(values), QUEUE_BITS).endCell().beginParse(),
      });
      const result = await tables.send({
        table,
        from: 'operator',
        to: contract.address,
        op: 'SetNextCards',
        cards: values,
        send: () =>
          contract.sendSetNextCards(world.operator.getSender(), MIN_TON_SET_NEXT_CARDS, { cards: { ref: nextCards } }),
      });
      if (result.ok) {
        tables.setQueueCopy(table, values);
      }
      await publish();

      return result;
    });
  };
