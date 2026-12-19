export const RANK_NAMES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;

const SUIT_MARKS = ['♠', '♥', '♦', '♣'] as const;

export const rankOf = (value: number): number => value % 13;

export const suitOf = (value: number): number => Math.floor(value / 13);

export const cardLabel = (value: number): string => `${RANK_NAMES[rankOf(value)]}${SUIT_MARKS[suitOf(value)]}`;

export const isAdjacent = (gate1Rank: number, gate2Rank: number): boolean => Math.abs(gate1Rank - gate2Rank) === 1;
