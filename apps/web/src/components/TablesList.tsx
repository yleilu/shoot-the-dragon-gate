import { useAtomValue, useSetAtom } from 'jotai';
import type { TableView } from '@/chain/types';
import { StaleValue } from '@/components/StaleValue';
import { Button } from '@/components/ui/button';
import { isOffline } from '@/game/channel';
import { formatDgs } from '@/game/format';
import { routeAtom, snapshotAtom } from '@/state/atoms';

const HEAD = 'sticky top-0 bg-card px-2 py-1.5 text-left font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--line)]';
const CELL = 'border-t px-2 py-1.5';
const NUMBER = `${CELL} text-right font-mono`;

const NOT_READY_CELL = '—';

const tableState = ({ ready, turn }: TableView): string => {
  if (!ready) {
    return 'not ready';
  }

  return turn === null ? 'no turn' : `${turn.player} on turn`;
};

const TableRow = ({ table, stale }: { readonly table: TableView; readonly stale: boolean }): React.JSX.Element => {
  const setRoute = useSetAtom(routeAtom);
  const { address, label, config, seats, pot, turn } = table;
  const open = (): void => setRoute({ page: 'table', table: address });

  return (
    <tr data-testid={`table-row-${address}`} className="cursor-pointer hover:bg-[#1d1d21]" onClick={open}>
      <td className={`${CELL} font-medium`}>{label}</td>
      <td className={`${CELL} max-w-36 truncate font-mono text-xs text-muted-foreground`} title={address}>
        {address}
      </td>
      {config === null ? (
        <>
          <td className={NUMBER}>
            <StaleValue stale={stale}>{NOT_READY_CELL}</StaleValue>
          </td>
          <td className={`${CELL} font-mono`}>
            <StaleValue stale={stale}>{NOT_READY_CELL}</StaleValue>
          </td>
          <td className={NUMBER}>
            <StaleValue stale={stale}>{NOT_READY_CELL}</StaleValue>
          </td>
          <td className={NUMBER}>
            <StaleValue stale={stale}>{NOT_READY_CELL}</StaleValue>
          </td>
        </>
      ) : (
        <>
          <td className={NUMBER}>
            <StaleValue stale={stale}>{formatDgs(config.blind)}</StaleValue>
          </td>
          <td className={`${CELL} font-mono`}>
            <StaleValue stale={stale}>
              {seats.length} / {config.maxSeats} <span className="text-muted-foreground">· min {config.minPlayers}</span>
            </StaleValue>
          </td>
          <td className={NUMBER}>
            <StaleValue stale={stale}>{config.turnTime} s</StaleValue>
          </td>
          <td className={NUMBER}>
            <StaleValue stale={stale}>{config.deckCount}</StaleValue>
          </td>
        </>
      )}
      <td className={NUMBER}>
        <StaleValue stale={stale}>{formatDgs(pot)}</StaleValue>
      </td>
      <td data-testid={`table-state-${address}`} className={`${CELL} ${turn === null ? 'text-muted-foreground' : ''}`}>
        <StaleValue stale={stale}>{tableState(table)}</StaleValue>
      </td>
      <td className={`${CELL} text-right`}>
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            open();
          }}
        >
          Open <span aria-hidden="true">→</span>
        </Button>
      </td>
    </tr>
  );
};

/** The Tables area of the lobby page: each table in the order of the snapshot, the test table first. */
export const TablesList = (): React.JSX.Element => {
  const { tables, consoleChannel } = useAtomValue(snapshotAtom);

  return (
    <section aria-labelledby="tables-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3">
        <h2 id="tables-heading" className="text-base font-semibold">
          Tables
        </h2>
        <span className="text-[13px] text-muted-foreground">
          <span className="font-mono">{tables.length}</span> on the chain
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={HEAD}>Table</th>
              <th className={HEAD}>Address</th>
              <th className={`${HEAD} text-right`}>Blind</th>
              <th className={HEAD}>Seats</th>
              <th className={`${HEAD} text-right`}>Turn</th>
              <th className={`${HEAD} text-right`}>Decks</th>
              <th className={`${HEAD} text-right`}>Pot</th>
              <th className={HEAD}>State</th>
              <th className={HEAD}>
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {tables.map((table) => (
              <TableRow key={table.address} table={table} stale={isOffline(consoleChannel)} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
