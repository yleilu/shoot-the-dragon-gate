import type { ReadyTableView } from '@/chain/types';
import { PendingMark } from '@/components/PendingMark';
import { StaleValue } from '@/components/StaleValue';
import { formatAmount, formatDgs } from '@/game/format';
import { pendingHint, potPending, shownPot, shownSeats } from '@/game/prediction';

/** The pot of the round area: its number, size, last change, the blind and the paid players. */
export const PotPanel = ({ table, stale }: { readonly table: ReadyTableView; readonly stale: boolean }): React.JSX.Element => {
  const { potNumber, lastPotChange, config } = table;
  // The pot size and the paid count are the shown copy. The pot number and the last change are confirmed only (demo.md *Predictions*).
  const seats = shownSeats(table);
  const paid = seats.filter((seat) => seat.paid).length;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[13px] text-muted-foreground">
        Pot #
        <StaleValue stale={stale}>
          <span data-testid="pot-number" className="font-mono">{potNumber}</span>
        </StaleValue>
      </span>
      <span className="leading-none">
        <StaleValue stale={stale}>
          <span data-testid="pot-size" className="font-mono text-4xl font-semibold tracking-tight">
            {formatDgs(shownPot(table))}
          </span>
        </StaleValue>{' '}
        <span className="text-sm text-muted-foreground">DGS</span>
        {potPending(table) ? (
          <>
            {' '}
            <PendingMark hint={pendingHint(table)} stale={stale} testId="pending-pot" />
          </>
        ) : null}
      </span>
      <span className="mt-1.5 font-mono text-xs text-muted-foreground">
        last:{' '}
        <StaleValue stale={stale}>
          <span data-testid="pot-change">{lastPotChange === null ? '—' : formatAmount(lastPotChange)}</span>
        </StaleValue>
      </span>
      <span className="text-xs text-muted-foreground">
        blind <span data-testid="pot-blind" className="font-mono">{formatDgs(config.blind)}</span> · paid{' '}
        <span data-testid="pot-paid" className="font-mono">
          {paid} / {seats.length}
        </span>
      </span>
    </div>
  );
};
