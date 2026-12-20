import { rankOf } from './cards';
import type { Choice } from './types';

export const maxBet = (pot: bigint, balance: bigint, equalRanks: boolean): bigint => {
  const share = balance / (equalRanks ? 3n : 2n);
  return pot < share ? pot : share;
};

export interface QuickStep {
  readonly label: 'Min' | '25%' | '50%' | '75%' | 'Max';
  readonly amount: bigint;
  readonly disabled: boolean;
}

export const quickSteps = (pot: bigint, blind: bigint, max: bigint): readonly QuickStep[] => {
  const amounts: readonly (readonly [QuickStep['label'], bigint])[] = [
    ['Min', blind],
    ['25%', (pot * 25n) / 100n],
    ['50%', (pot * 50n) / 100n],
    ['75%', (pot * 75n) / 100n],
    ['Max', max],
  ];
  return amounts.map(([label, amount]) => ({ label, amount, disabled: amount > max }));
};

export const defaultSide = (gateRank: number, shoe: readonly number[]): Choice => {
  const countWhere = (test: (rank: number) => boolean): number =>
    shoe.reduce((sum, count, value) => (test(rankOf(value)) ? sum + count : sum), 0);
  const above = countWhere((rank) => rank > gateRank);
  const below = countWhere((rank) => rank < gateRank);
  return above >= below ? 'high' : 'low';
};
