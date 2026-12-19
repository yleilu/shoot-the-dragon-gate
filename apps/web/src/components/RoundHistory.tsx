import type { HistoryEntry, Outcome } from '@/chain/types';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cardLabel } from '@/game/cards';
import { formatAmount, formatDgs } from '@/game/format';
import { cn } from '@/lib/utils';

const OUTCOME_TEXT: Readonly<Record<Outcome, string>> = {
  adjacent: 'no move',
  win: 'win',
  lose: 'lose',
  post: 'post',
  sameRank: 'same rank',
  pass: 'pass',
  timeout: 'timeout',
  leave: 'leave',
};

const CELL = 'border-t px-2 py-[7px]';

const HEAD = 'sticky top-0 bg-card px-2 py-1.5 text-left font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--line)]';

const HistoryRow = ({ entry }: { readonly entry: HistoryEntry }): React.JSX.Element => {
  const { roundId, player, gate1, gate2, hitCard, choice, bet, outcome, amount, seatRemoved } = entry;

  return (
    <tr
      data-testid="history-entry"
      data-round-id={roundId.toString()}
      data-outcome={outcome}
      data-player={player}
      data-amount={formatAmount(amount)}
      data-hit-card={hitCard === null ? '' : String(hitCard)}
    >
      <td className={`${CELL} font-mono`}>{roundId.toString()}</td>
      <td className={CELL}>{player}</td>
      <td className={`${CELL} font-mono`}>
        {cardLabel(gate1)} {cardLabel(gate2)}
      </td>
      <td className={`${CELL} font-mono`}>{hitCard === null ? '—' : cardLabel(hitCard)}</td>
      <td className={CELL}>{choice === null ? '—' : choice}</td>
      <td className={`${CELL} text-right font-mono`}>{formatDgs(bet)}</td>
      <td className={CELL}>
        {OUTCOME_TEXT[outcome]}
        {seatRemoved ? ' · seat removed' : ''}
      </td>
      <td className={`${CELL} text-right font-mono`}>{formatAmount(amount)}</td>
    </tr>
  );
};

/** The round history of the round area: one entry for each ended round, newest first. */
export const RoundHistory = ({ history }: { readonly history: readonly HistoryEntry[] }): React.JSX.Element => (
  <div className="flex flex-col gap-1.5 border-t pt-3.5">
    <h3 className="text-[13px] font-semibold text-muted-foreground">
      Round history <span className="font-normal text-[var(--dim)]">· {history.length} rounds · newest first</span>
    </h3>
    <ScrollArea className="h-[220px]" aria-label="Round history, scrollable">
      <table data-testid="history" className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={HEAD}>#</th>
            <th className={HEAD}>Player</th>
            <th className={HEAD}>Gate</th>
            <th className={HEAD}>Hit</th>
            <th className={HEAD}>Choice</th>
            <th className={cn(HEAD, 'text-right')}>Bet</th>
            <th className={HEAD}>Outcome</th>
            <th className={cn(HEAD, 'text-right')}>Change</th>
          </tr>
        </thead>
        <tbody>
          {history.map((entry) => (
            <HistoryRow key={entry.roundId.toString()} entry={entry} />
          ))}
        </tbody>
      </table>
    </ScrollArea>
  </div>
);
