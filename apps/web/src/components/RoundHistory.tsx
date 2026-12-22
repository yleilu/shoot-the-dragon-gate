import type { HistoryEntry, Outcome, RemovalEntry, RoundEntry } from '@/chain/types';
import { PlayerName } from '@/components/PlayerName';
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

const REMOVAL_TEXT: Readonly<Record<RemovalEntry['reason'], string>> = {
  shortTurn: 'seat removed · balance below one blind at two turns in a row',
  timeout: 'seat removed · second Timeout in a row',
};

const SKIP_TEXT = 'turn skipped · balance below one blind';

/** The row of a skip or a seat removal: no round id, no cards and no money change. */
const EventRow = ({ entry, text, names }: { readonly entry: HistoryEntry; readonly text: string; readonly names: ReadonlyMap<string, string> }): React.JSX.Element => (
  <tr data-testid="history-entry" data-kind={entry.kind} data-player={entry.player}>
    <td className={`${CELL} font-mono text-muted-foreground`}>—</td>
    <td className={CELL}>
      <PlayerName player={entry.player} names={names} />
    </td>
    <td colSpan={6} className={CELL}>
      <span aria-hidden="true">⚠ </span>
      {text}
    </td>
  </tr>
);

const RoundRow = ({ entry, names }: { readonly entry: RoundEntry; readonly names: ReadonlyMap<string, string> }): React.JSX.Element => {
  const { roundId, player, gate1, gate2, hitCard, choice, bet, outcome, amount, seatRemoved } = entry;

  return (
    <tr
      data-testid="history-entry"
      data-kind="round"
      data-round-id={roundId.toString()}
      data-outcome={outcome}
      data-player={player}
      data-amount={formatAmount(amount)}
      data-hit-card={hitCard === null ? '' : String(hitCard)}
    >
      <td className={`${CELL} font-mono`}>{roundId.toString()}</td>
      <td className={CELL}>
        <PlayerName player={player} names={names} />
      </td>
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

const HistoryRow = ({ entry, names }: { readonly entry: HistoryEntry; readonly names: ReadonlyMap<string, string> }): React.JSX.Element => {
  switch (entry.kind) {
    case 'round':
      return <RoundRow entry={entry} names={names} />;
    case 'skip':
      return <EventRow entry={entry} text={SKIP_TEXT} names={names} />;
    case 'removal':
      return <EventRow entry={entry} text={REMOVAL_TEXT[entry.reason]} names={names} />;
  }
};

/** The round history of the round area: one entry for each ended round, each skip and each seat removal, newest first. */
export const RoundHistory = ({ history, names }: { readonly history: readonly HistoryEntry[]; readonly names: ReadonlyMap<string, string> }): React.JSX.Element => (
  <div className="flex flex-col gap-1.5 border-t pt-3.5">
    <h3 className="text-[13px] font-semibold text-muted-foreground">
      Round history <span className="font-normal text-[var(--dim)]">· {history.length} entries · newest first</span>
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
            <HistoryRow key={entry.seq} entry={entry} names={names} />
          ))}
        </tbody>
      </table>
    </ScrollArea>
  </div>
);
