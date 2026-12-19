import { fullShoe } from './shoe-copy';

/** A full 1-deck shoe with the counts of the given card values replaced. */
export const shoeWith = (overrides: Readonly<Record<number, number>>): number[] => {
  const shoe = fullShoe(1);
  Object.entries(overrides).forEach(([value, count]) => {
    shoe[Number(value)] = count;
  });
  return shoe;
};
