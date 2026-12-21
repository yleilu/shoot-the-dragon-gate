import type { RoundEntry } from '@/chain/types';
import { CardFace } from '@/components/CardFace';
import { WaitingHeader } from '@/components/WaitingHeader';
import { Button } from '@/components/ui/button';

interface NoticeRoundProps {
  readonly entry: RoundEntry;
  /** False when a screen on top of the notice shows the header (the Timeout overlay). */
  readonly header?: boolean;
  readonly children?: React.ReactNode;
}

/** The player and the gate cards of an ended round that the on-turn card still shows. */
export const NoticeRound = ({ entry, header = true, children }: NoticeRoundProps): React.JSX.Element => (
  <>
    {header ? <WaitingHeader name={entry.player} roundId={entry.roundId} outcome={entry.outcome === 'adjacent' ? 'no move' : 'timeout'} /> : null}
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
  readonly entry: RoundEntry;
  readonly onNext: () => void;
}

/**
 * The on-turn card after a round with adjacent gates (demo.md *On-turn card*, **Adjacent gates**):
 * the gate cards and one button. The button sends no message. The table already moved the turn.
 */
export const AdjacentNotice = ({ entry, onNext }: AdjacentNoticeProps): React.JSX.Element => (
  <NoticeRound entry={entry}>
    <p className="text-sm">Adjacent gates: the round has no move.</p>
    <Button size="lg" className="mt-auto font-semibold" onClick={onNext}>
      No move, next round
    </Button>
  </NoticeRound>
);
