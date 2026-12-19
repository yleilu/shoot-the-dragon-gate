import type { MaintainerState } from './types';

const OK_FACTOR = 10n;

export const maintainerState = (ton: bigint, reserve: bigint): MaintainerState => {
  if (ton >= OK_FACTOR * reserve) {
    return 'ok';
  }
  return ton >= reserve ? 'low' : 'too low';
};
