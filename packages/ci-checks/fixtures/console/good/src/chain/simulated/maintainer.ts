import { Blockchain } from '@ton/sandbox';

export const build = (timeout: { toCell: () => unknown }) => [Blockchain, Timeout.toCell(timeout)];
