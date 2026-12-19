const CARD_VALUES = 52;

export const fullShoe = (deckCount: number): number[] => Array<number>(CARD_VALUES).fill(deckCount);

export const removeCard = (shoe: readonly number[], value: number): number[] =>
  shoe.map((count, index) => (index === value ? Math.max(0, count - 1) : count));

export const cardsIn = (shoe: readonly number[]): number => shoe.reduce((sum, count) => sum + count, 0);

export const applyRoundStarted = (
  shoe: readonly number[],
  deckCount: number,
  gate1: number,
  gate2: number,
): number[] => {
  const reshuffled = cardsIn(shoe) * 2 < deckCount * CARD_VALUES ? fullShoe(deckCount) : shoe;
  return removeCard(removeCard(reshuffled, gate1), gate2);
};
