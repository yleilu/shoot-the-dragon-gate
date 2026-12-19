import { rankOf } from './cards';
import { cardsIn } from './shoe-copy';

export type TileKind = 'between' | 'outside' | 'post' | 'above' | 'below' | 'same';

export interface TileChance {
  readonly tile: TileKind;
  readonly cards: number;
  readonly total: number;
}

export const tileChances = (
  gate1Rank: number,
  gate2Rank: number,
  shoe: readonly number[],
): readonly TileChance[] => {
  const total = cardsIn(shoe);
  const countWhere = (test: (rank: number) => boolean): number =>
    shoe.reduce((sum, count, value) => (test(rankOf(value)) ? sum + count : sum), 0);
  const tile = (kind: TileKind, test: (rank: number) => boolean): TileChance => ({
    tile: kind,
    cards: countWhere(test),
    total,
  });

  if (gate1Rank === gate2Rank) {
    return [
      tile('above', (rank) => rank > gate1Rank),
      tile('below', (rank) => rank < gate1Rank),
      tile('same', (rank) => rank === gate1Rank),
    ];
  }
  const low = Math.min(gate1Rank, gate2Rank);
  const high = Math.max(gate1Rank, gate2Rank);
  return [
    tile('between', (rank) => rank > low && rank < high),
    tile('outside', (rank) => rank < low || rank > high),
    tile('post', (rank) => rank === low || rank === high),
  ];
};
