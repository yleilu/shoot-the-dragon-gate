import { isAdjacent } from './cards';

export type ResultLine =
  | { kind: 'between' | 'outside' | 'post' | 'same' | 'adjacent' }
  | { kind: 'equal'; high: 'win' | 'lose'; low: 'win' | 'lose' };

export const resultLine = (gate1Rank: number, gate2Rank: number, hitRank: number | null): ResultLine => {
  if (isAdjacent(gate1Rank, gate2Rank)) {
    return { kind: 'adjacent' };
  }
  if (hitRank === null) {
    throw new RangeError('A hit card is necessary when the gate ranks are not adjacent');
  }
  if (gate1Rank === gate2Rank) {
    if (hitRank === gate1Rank) {
      return { kind: 'same' };
    }
    const above = hitRank > gate1Rank;
    return { kind: 'equal', high: above ? 'win' : 'lose', low: above ? 'lose' : 'win' };
  }
  const low = Math.min(gate1Rank, gate2Rank);
  const high = Math.max(gate1Rank, gate2Rank);
  if (hitRank === low || hitRank === high) {
    return { kind: 'post' };
  }
  return { kind: hitRank > low && hitRank < high ? 'between' : 'outside' };
};

export const resultText = (line: ResultLine): string => {
  switch (line.kind) {
    case 'between':
      return 'win 1×';
    case 'outside':
      return 'lose 1×';
    case 'post':
      return 'lose 2×';
    case 'same':
      return 'lose 3×';
    case 'adjacent':
      return 'no move';
    case 'equal':
      return `High: ${line.high} 1× · Low: ${line.low} 1×`;
  }
};
