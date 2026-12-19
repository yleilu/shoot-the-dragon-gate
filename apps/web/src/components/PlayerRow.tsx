import { useAtomValue } from 'jotai';
import type { PlayerResult, PlayerView, SeatView, TableView } from '@/chain/types';
import { BalancePopover } from '@/components/BalancePopover';
import { Button } from '@/components/ui/button';
import { rankOf } from '@/game/cards';
import { formatDgs } from '@/game/format';
import { cn } from '@/lib/utils';
import { chainAtom, turnInputAtom } from '@/state/atoms';

/** The result of the last action of a row: `null` while none is known. */
export type RowResult = PlayerResult | null;

interface PlayerRowProps {
  readonly player: PlayerView;
  readonly table: TableView;
  /** The seat of the player, or `null` for a bench player. */
  readonly seat: SeatView | null;
  readonly result: RowResult;
  /** Runs one action of the row and records its result. */
  readonly onAction: (player: string, run: () => Promise<PlayerResult>) => void;
}

const resultText = (result: RowResult): string => {
  if (result === null) {
    return '';
  }

  return result.ok ? 'ok' : `${'exitCode' in result ? result.exitCode : result.code} ${result.name}`;
};

/**
 * The skip mark of a seated player with a pending skip (demo.md *Skip mark*). Its hint shows the
 * amount that the player needs: one blind less the player balance.
 */
const SkipMark = ({ needed }: { readonly needed: bigint }): React.JSX.Element => (
  <span
    data-testid="skip-mark"
    title={needed > 0n ? `Deposit ${formatDgs(needed)} DGS or more` : 'The player balance covers one blind'}
    className="rounded-md border border-[var(--acc-line)] px-2 py-0.5 text-xs"
  >
    <span aria-hidden="true">⚠ </span>
    Turn skipped. Deposit to one blind or more before the next turn, else the table removes the seat.
  </span>
);

/**
 * The row of one player on a table page: the two balance popovers and the actions Join, Leave,
 * Shoot and Pass. Each action goes to the table, and the table checks it (principle 1).
 */
export const PlayerRow = ({ player, table, seat, result, onAction }: PlayerRowProps): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const { bet, choice } = useAtomValue(turnInputAtom(table.address));
  const { name, address, dgs } = player;
  const { turn } = table;
  const onTurn = turn !== null && turn.player === name;
  const equalGates = turn !== null && rankOf(turn.gate1) === rankOf(turn.gate2);
  const run = (action: () => Promise<PlayerResult>): void => onAction(name, action);
  const place = seat === null ? null : table.seats.indexOf(seat) + 1;
  const balance = table.balances.get(address) ?? 0n;

  return (
    <div
      data-testid={seat === null ? `bench-row-${name}` : `seated-row-${name}`}
      className={cn(
        'flex flex-wrap items-center gap-3.5 rounded-lg border px-4 py-2.5',
        seat === null ? 'border-dashed' : 'bg-card',
        onTurn && 'border-[var(--acc-line)]',
      )}
    >
      <span className="w-[18px] font-mono text-[13px] text-muted-foreground">{place === null ? '' : place}</span>
      <div
        aria-hidden="true"
        className="flex size-8 items-center justify-center rounded-md bg-[#d4d4d8] text-sm font-bold text-[#18181b]"
      >
        {name.slice(0, 1)}
      </div>
      <div className="flex min-w-[120px] flex-col">
        <span className="text-sm font-semibold">{name}</span>
        <span className="max-w-40 truncate font-mono text-xs text-muted-foreground" title={address}>
          {address}
        </span>
      </div>
      {seat === null ? null : (
        <span className="rounded-md bg-[#222226] px-2 py-0.5 text-xs text-muted-foreground">
          blind {seat.paid ? 'paid' : 'due'} · Timeouts <span className="font-mono">{seat.timeoutCount}</span>
        </span>
      )}
      {seat !== null && table.skipMarks.has(name) ? <SkipMark needed={table.config.blind - balance} /> : null}
      <div className="flex-auto" />
      <BalancePopover
        testId={`wallet-balance-${name}`}
        label="wallet"
        balance={dgs}
        action="Deposit"
        onSend={(amount) => run(() => chain.deposit(name, table.address, amount))}
      />
      <BalancePopover
        testId={`table-balance-${name}`}
        label="balance"
        balance={balance}
        action="Withdraw"
        onSend={(amount) => run(() => chain.withdraw(name, table.address, amount))}
      />
      <div className="flex gap-1.5">
        <Button variant="outline" size="sm" onClick={() => run(() => chain.join(name, table.address))}>
          Join
        </Button>
        <Button variant="outline" size="sm" onClick={() => run(() => chain.leave(name, table.address))}>
          Leave
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => run(() => chain.shoot(name, table.address, bet, equalGates ? choice : null))}
        >
          Shoot
        </Button>
        <Button variant="outline" size="sm" onClick={() => run(() => chain.pass(name, table.address))}>
          Pass
        </Button>
      </div>
      <span className="min-w-[120px] font-mono text-xs">
        {result === null || result.ok ? null : <span aria-hidden="true">⚠ </span>}
        <span data-testid={`row-result-${name}`}>{resultText(result)}</span>
      </span>
    </div>
  );
};
