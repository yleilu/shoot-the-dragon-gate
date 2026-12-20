import { pickCardValues } from './suits';

/** The `SetNextCards` list of the next cards control, and whether its first card is the filler. */
export interface NextCardsList {
  readonly values: readonly number[];
  readonly filler: boolean;
}

/**
 * Picks the filler at random from the cards that the shoe copy holds, less one card for each value
 * of `needed` (demo.md *Next cards control*, **Send during a waiting turn**, step 4).
 *
 * @param shoe - The shoe copy: the count of each card value.
 * @param needed - The card values of the ranks.
 * @param random - A random source from 0 (inclusive) to 1 (exclusive).
 * @returns The card value of the filler, or `null` when no card is left.
 */
const pickFiller = (shoe: readonly number[], needed: readonly number[], random: () => number): number | null => {
  const left = shoe.map((count, value) => Math.max(0, count - needed.filter((card) => card === value).length));
  const pool = left.flatMap((count, value) => Array<number>(count).fill(value));

  return pool[Math.floor(random() * pool.length)] ?? null;
};

/**
 * The list that Send of the next cards control sends (demo.md *Next cards control*). The card
 * values of the ranks follow the suit rule. With a waiting turn, the filler comes first, so that
 * the waiting turn draws it as its hit card and the next round draws the cards of the ranks.
 *
 * @param ranks - The ranks in the order of the draws.
 * @param shoe - The shoe copy: the count of each card value.
 * @param waiting - True when a turn waits at the moment of Send.
 * @param random - A random source from 0 (inclusive) to 1 (exclusive).
 */
export const nextCardsList = (
  ranks: readonly number[],
  shoe: readonly number[],
  waiting: boolean,
  random: () => number,
): NextCardsList => {
  const values = pickCardValues(ranks, shoe);
  const filler = waiting ? pickFiller(shoe, values, random) : null;

  return filler === null ? { values, filler: false } : { values: [filler, ...values], filler: true };
};
