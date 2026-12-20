import { Blockchain } from '@ton/sandbox';

export const Table = (timeout: unknown) => <div>{String(Blockchain)}{String(Timeout.toCell(timeout))}</div>;
