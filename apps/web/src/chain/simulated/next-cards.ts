import { beginCell } from '@ton/core';
import { minTon, testGameTable } from '@stdg/contracts-ts';
import { nextCardsList } from '../../game/filler';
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
  /** The random source of the filler, from 0 (inclusive) to 1 (exclusive). */
  readonly random?: () => number;
}

/** Sends one `SetNextCards` inside a serial job. `filler` marks the first card of the list as the filler. */
export type SendList = (table: string, values: readonly number[], filler: boolean) => Promise<ActionResult>;

const VALUE_BITS = 6;
const QUEUE_BITS = 192;

/** The 192 bits of `NextCards.values`: 6 bits for each card value, the first card in the highest bits. */
const packValues = (values: readonly number[]): bigint =>
  values.reduce<bigint>(
    (packed, value, index) => packed | (BigInt(value) << BigInt(QUEUE_BITS - VALUE_BITS * (index + 1))),
    0n,
  );

/**
 * Creates the send of one `SetNextCards` from `operator` with the minimum TON of a
 * `SetNextCards` at the fee prices of the chain. It logs the
 * message with its cards and records its result on the table view. When the table accepts it, the
 * queue copy becomes `values`, with the filler mark when `filler` is true (`demo.md` *Queue copy*,
 * step 1). It runs inside a serial job and publishes nothing.
 *
 * @param world - The simulated world with the operator wallet.
 * @param tables - The table registry.
 */
export const createSendList =
  (world: SimulatedWorld, tables: TableRegistry): SendList =>
  async (table, values, filler) => {
    const contract = tables.contract(table);
    const nextCards = testGameTable.NextCards.create({
      count: BigInt(values.length),
      values: beginCell().storeUint(packValues(values), QUEUE_BITS).endCell().beginParse(),
    });
    // WIP not final: docs/specs/demo.md Blocks, tracked in P3 — the SetNextCards sends at once inside its serial job, also with blocks
    const result = await tables.send({
      table,
      from: 'operator',
      to: contract.address,
      op: 'SetNextCards',
      cards: values,
      send: () => contract.sendSetNextCards(world.operator.getSender(), minTon('SetNextCards', world.feePrices()), { cards: { ref: nextCards } }),
    });
    // WIP end: docs/specs/demo.md Blocks
    tables.recordNextCards(table, values, filler, result);

    return result;
  };

/**
 * Creates the guard of the messages that end a waiting turn with no hit draw: a Pass, a Timeout and
 * a Leave of the player on turn (`demo.md` *Next cards control*, **A waiting turn with no hit
 * draw**). When the first card of the queue copy is the filler, the guard first sends the queue copy
 * less its first card. When the table refuses the message, it sends the earlier list again. It runs
 * inside a serial job, so no tick runs between the messages.
 *
 * @param sendList - The send of one `SetNextCards`.
 * @param tables - The table registry.
 * @returns The guard: `onTurn` is the sender of a Pass or a Leave, or `null` for a Timeout.
 */
export const createFillerGuard =
  (sendList: SendList, tables: TableRegistry) =>
  async (table: string, onTurn: string | null, send: () => Promise<ActionResult>): Promise<ActionResult> => {
    const { queueCopy, queueFiller, turn } = tables.view(table);
    const playerOnTurn = turn !== null && (onTurn === null || turn.player === onTurn);
    if (!queueFiller || !playerOnTurn) {
      return send();
    }
    const earlier = [...queueCopy];
    await sendList(table, earlier.slice(1), false);
    const result = await send();
    if (!result.ok) {
      await sendList(table, earlier, true);
    }

    return result;
  };

/** The filler guard of `createFillerGuard`. */
export type FillerGuard = ReturnType<typeof createFillerGuard>;

/**
 * Creates `setNextCards` of the test controls: one `SetNextCards` with `values` as they are, with no
 * filler, on the serial runner.
 *
 * @param context - The world, the table registry, the serial runner and the publish step.
 */
export const createSetNextCards =
  (context: NextCardsContext): ((table: string, values: readonly number[]) => Promise<ActionResult>) =>
  (table, values) => {
    const { world, tables, run, publish } = context;
    const sendList = createSendList(world, tables);

    return run(async () => {
      const result = await sendList(table, values, false);
      await publish();

      return result;
    });
  };

/**
 * Creates `sendNextCards` of the test controls, the Send of the next cards control. At the moment
 * of the send, inside the serial job, it reads the table view: the card values follow the suit rule
 * of the shoe copy, and with a waiting turn the filler comes first (`demo.md` *Next cards control*).
 *
 * @param context - The world, the table registry, the serial runner, the publish step and the random source.
 */
export const createSendNextCards =
  (context: NextCardsContext): ((table: string, ranks: readonly number[]) => Promise<ActionResult>) =>
  (table, ranks) => {
    const { world, tables, run, publish, random = Math.random } = context;
    const sendList = createSendList(world, tables);

    return run(async () => {
      const { shoeCopy, turn } = tables.view(table);
      const { values, filler } = nextCardsList(ranks, shoeCopy, turn !== null, random);
      const result = await sendList(table, values, filler);
      await publish();

      return result;
    });
  };
