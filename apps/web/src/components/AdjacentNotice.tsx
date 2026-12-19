import type { HistoryEntry } from '@/chain/types';
import { CardFace } from '@/components/CardFace';
import { Button } from '@/components/ui/button';

interface NoticeRoundProps {
  readonly entry: HistoryEntry;
  readonly children?: React.ReactNode;
}

/** The player and the gate cards of an ended round that the on-turn card still shows. */
export const NoticeRound = ({ entry, children }: NoticeRoundProps): React.JSX.Element => (
  <>
    <header className="flex items-center gap-2.5 border-b px-[18px] py-3.5">
      <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-[#d4d4d8] text-sm font-bold text-[#18181b]">
        {entry.player.slice(0, 1)}
      </span>
      <span className="font-semibold">{entry.player}&apos;s turn</span>
      <span className="font-mono text-xs text-muted-foreground">round {entry.roundId.toString()}</span>
    </header>
    <div className="flex flex-auto flex-col gap-3.5 px-[18px] py-4">
      <div className="flex gap-2">
        <CardFace testId="notice-gate-1" value={entry.gate1} emptyLabel="gate" />
        <CardFace testId="notice-gate-2" value={entry.gate2} emptyLabel="gate" />
      </div>
      {children}
    </div>
  </>
);

interface AdjacentNoticeProps {
  readonly entry: HistoryEntry;
  readonly onNext: () => void;
}

/**
 * The on-turn card after a round with adjacent gates (demo.md *On-turn card*, **Adjacent gates**):
 * the gate cards and one button. The button sends no message. The table already moved the turn.
 */
export const AdjacentNotice = ({ entry, onNext }: AdjacentNoticeProps): React.JSX.Element => (
  <NoticeRound entry={entry}>
    <p className="text-sm">Adjacent gates: the round has no move.</p>
    <p className="text-xs text-muted-foreground">The turn of the next player already runs on the chain.</p>
    <Button size="lg" className="mt-auto font-semibold" onClick={onNext}>
      No move, next round
    </Button>
  </NoticeRound>
);
