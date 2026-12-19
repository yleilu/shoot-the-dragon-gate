const SUITS = 4;

export const pickCardValues = (ranks: readonly number[], shoe: readonly number[]): number[] => {
  const left = [...shoe];
  return ranks.map((rank) => {
    const suit = Array.from({ length: SUITS }, (_, s) => s).find((s) => (left[rank + 13 * s] ?? 0) > 0) ?? 0;
    const value = rank + 13 * suit;
    if ((left[value] ?? 0) > 0) {
      left[value] = (left[value] ?? 0) - 1;
    }
    return value;
  });
};
