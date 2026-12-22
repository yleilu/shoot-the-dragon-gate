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
  /** Runs at the end of the job of a send (`ActionContext.afterSend`). */
  readonly afterSend: (settled: Promise<unknown>) => Promise<void>;
  /** The random source of the filler, from 0 (inclusive) to 1 (exclusive). */
  readonly random?: () => number;
}

/** A message on the list of the next block. `settled` gives its result at the finality block of its trace. */
export interface Settling {
  readonly settled: Promise<ActionResult>;
}

/**
 * Puts one `SetNextCards` on the list of the next block, inside a serial job. `filler` marks the
 * first card of the list as the filler.
 */
export type SendList = (table: string, values: readonly number[], filler: boolean) => Promise<Settling>;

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
 * `SetNextCards` at the fee prices of the chain. When the table accepts it, the queue copy becomes
 * `values` at the transaction of the table, with the filler mark when `filler` is true (`demo.md`
 * *Queue copy*, step 1). At its result, it logs the message with its cards and records a refusal on
 * the table view. It runs inside a serial job, waits for no block and publishes nothing.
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
    const { settled } = await tables.enqueue({
      table,
      from: 'operator',
      to: contract.address,
      op: 'SetNextCards',
      cards: values,
      send: () => contract.sendSetNextCards(world.operator.getSender(), minTon('SetNextCards', world.feePrices()), { cards: { ref: nextCards } }),
      // demo.md *Queue copy*, step 1, at the transaction of the table, so a later draw removes a card of this list.
      atTable: (view, accepted) =>
        accepted ? { ...view, queueCopy: [...values], queueFiller: filler && values.length > 0, nextCardsResult: { ok: true } } : view,
    });

    return {
      settled: settled.then((result) => {
        if (!result.ok) {
          tables.recordNextCardsRefusal(table, result);
        }

        return result;
      }),
    };
  };

/** The messages of the filler guard: `settled` is the result of the guarded message, `finished` also waits for the job of a second `SetNextCards`. */
export interface Guarded extends Settling {
  readonly finished: Promise<ActionResult>;
}

/**
 * Creates the guard of the messages that end a waiting turn with no hit draw: a Pass, a Timeout and
 * a Leave of the player on turn (`demo.md` *Next cards control*, **A waiting turn with no hit
 * draw**). When the first card of the queue copy is the filler, the guard first puts the queue copy
 * less its first card on the list of the next block, then the message. It runs inside a serial job,
 * so both messages go on the list of one block. When the table refuses the message and the turn of
 * that player in that round still waits, a new serial job puts the earlier list on the list of the
 * next block. When the turn ended, for example with a Timeout, the next round already drew its cards,
 * so the guard sends nothing more.
 *
 * @param sendList - The send of one `SetNextCards`.
 * @param context - The table registry, the serial runner, the step at the end of the job of a send and
 *   the error handler of a message whose result no caller waits for.
 * @returns The guard: `onTurn` is the sender of a Pass or a Leave, or `null` for a Timeout.
 */
export const createFillerGuard =
  (sendList: SendList, context: Pick<NextCardsContext, 'tables' | 'run' | 'afterSend'> & { readonly onError: (error: unknown) => void }) =>
  async (table: string, onTurn: string | null, send: () => Promise<Settling>): Promise<Guarded> => {
    const { tables, run, afterSend, onError } = context;
    const { queueCopy, queueFiller, turn, roundId } = tables.view(table);
    const playerOnTurn = turn !== null && (onTurn === null || turn.player === onTurn);
    if (!queueFiller || turn === null || !playerOnTurn) {
      const { settled } = await send();

      return { settled, finished: settled };
    }
    const earlier = [...queueCopy];
    const dropped = await sendList(table, earlier.slice(1), false);
    dropped.settled.catch(onError);
    const { settled } = await send();
    // True while the turn of the guarded player in the round of the guarded message still waits.
    const turnWaits = (): boolean => {
      const now = tables.view(table);

      return now.roundId === roundId && now.turn !== null && now.turn.player === turn.player;
    };
    const finished = settled.then(async (result) => {
      if (!result.ok) {
        await run(async () => {
          if (!turnWaits()) {
            return;
          }
          const again = await sendList(table, earlier, true);
          await afterSend(again.settled.catch(onError));
        }).catch(onError);
      }

      return result;
    });

    return { settled, finished };
  };

/** The filler guard of `createFillerGuard`. */
export type FillerGuard = ReturnType<typeof createFillerGuard>;

/**
 * Runs `send` on the serial runner. The job ends after the send, and the result comes outside the
 * job, so that the job waits for no block (`demo.md` *Blocks*).
 */
const sendInJob = async (context: NextCardsContext, send: () => Promise<Settling>): Promise<ActionResult> => {
  const { settled } = await context.run(async () => {
    const sent = await send();
    await context.afterSend(sent.settled);

    return sent;
  });

  return settled;
};

/**
 * Creates `setNextCards` of the test controls: one `SetNextCards` with `values` as they are, with no
 * filler, on the serial runner.
 *
 * @param context - The world, the table registry, the serial runner and the step after a send.
 */
export const createSetNextCards =
  (context: NextCardsContext): ((table: string, values: readonly number[]) => Promise<ActionResult>) =>
  (table, values) => {
    const sendList = createSendList(context.world, context.tables);

    return sendInJob(context, () => sendList(table, values, false));
  };

/**
 * Creates `sendNextCards` of the test controls, the Send of the next cards control. At the moment
 * of the send, inside the serial job, it reads the table view: the card values follow the suit rule
 * of the shoe copy, and with a waiting turn the filler comes first (`demo.md` *Next cards control*).
 *
 * @param context - The world, the table registry, the serial runner, the step after a send and the random source.
 */
export const createSendNextCards =
  (context: NextCardsContext): ((table: string, ranks: readonly number[]) => Promise<ActionResult>) =>
  (table, ranks) => {
    const { world, tables, random = Math.random } = context;
    const sendList = createSendList(world, tables);

    return sendInJob(context, () => {
      const { shoeCopy, turn } = tables.view(table);
      const { values, filler } = nextCardsList(ranks, shoeCopy, turn !== null, random);

      return sendList(table, values, filler);
    });
  };
