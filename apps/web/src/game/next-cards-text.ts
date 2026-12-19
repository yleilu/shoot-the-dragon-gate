import { cardLabel } from './cards';

/** The queue status line. The filler shows apart from the other cards (demo.md *Next cards control*). */
export const queueText = (queue: readonly number[], filler: boolean): string => {
  if (queue.length === 0) {
    return 'empty · the draws use random()';
  }
  const [first, ...rest] = queue;
  const count = `set · ${queue.length} ${queue.length === 1 ? 'card' : 'cards'}`;

  return filler && first !== undefined
    ? `${count} · filler ${cardLabel(first)} for this turn, then ${rest.map(cardLabel).join(' ')}`
    : count;
};

/**
 * The Result line. With a waiting turn, the hit card of that turn is random, and the next round gets
 * the cards and their outcome (demo.md *Next cards control*).
 */
export const resultLineText = (cards: string, outcome: string, waiting: boolean): string =>
  waiting ? `this turn: random; next round: ${cards} · ${outcome}` : `${cards} · ${outcome}`;
