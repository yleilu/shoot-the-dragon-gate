import type { ReadyTableView } from '@/chain/types';
import { formatAmount, formatDgs } from '@/game/format';

/** The pot of the round area: its number, size, last change, the blind and the paid players. */
export const PotPanel = ({ table }: { readonly table: ReadyTableView }): React.JSX.Element => {
  const { potNumber, pot, lastPotChange, config, seats } = table;
  const paid = seats.filter((seat) => seat.paid).length;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[13px] text-muted-foreground">
        Pot #<span data-testid="pot-number" className="font-mono">{potNumber}</span>
      </span>
      <span className="leading-none">
        <span data-testid="pot-size" className="font-mono text-4xl font-semibold tracking-tight">
          {formatDgs(pot)}
        </span>{' '}
        <span className="text-sm text-muted-foreground">DGS</span>
      </span>
      <span className="mt-1.5 font-mono text-xs text-muted-foreground">
        last: <span data-testid="pot-change">{lastPotChange === null ? '—' : formatAmount(lastPotChange)}</span>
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
