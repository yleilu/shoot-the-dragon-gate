import type { RemovalEntry } from '@/chain/types';
import { Button } from '@/components/ui/button';

interface RemovalNoticeProps {
  readonly entry: RemovalEntry;
  /** The player of the screen that the click shows next (`overlayNextPlayer`), or `null` with none. */
  readonly nextPlayer: string | null;
  readonly onNext: () => void;
}

/**
 * The removal screen of the on-turn card (demo.md *On-turn card*, **Removal screen**): a seat
 * removal at a turn start, its reason, the next player on turn and one button. The button sends no
 * message. The table already removed the seat and moved the turn.
 */
export const RemovalNotice = ({ entry, nextPlayer, onNext }: RemovalNoticeProps): React.JSX.Element => (
  <div data-testid="removal-screen" className="flex flex-auto flex-col items-center justify-center gap-2.5 px-8 py-6 text-center">
    <p className="text-base font-semibold">
      <span aria-hidden="true">⚠ </span>
      {entry.player} lost the seat
    </p>
    <p className="text-[13px]">
      The player balance was less than one blind at two turns in a row of {entry.player}.
    </p>
    <p className="text-[13px] text-muted-foreground">
      Next on turn: <span className="text-foreground">{nextPlayer ?? 'no player'}</span>
    </p>
    <Button size="lg" className="mt-2 font-semibold" onClick={onNext}>
      Seat removed, next round
    </Button>
  </div>
);
