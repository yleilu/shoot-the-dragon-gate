import type { ReadyTableView, TableView } from './types';

/**
 * True when the table is ready: it holds its config. A table whose `get_version()` gives 0.0.0 is
 * not ready (`demo.md` *Table not ready*).
 *
 * @param table - The view of the table.
 */
export const isReady = (table: TableView): table is ReadyTableView => table.ready && table.config !== null;
