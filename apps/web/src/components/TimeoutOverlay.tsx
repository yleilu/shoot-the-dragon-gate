import { WaitingHeader } from '@/components/WaitingHeader';
import { Button } from '@/components/ui/button';
import type { OverlayState } from '@/game/card-wait';

interface TimeoutOverlayProps {
  readonly state: Exclude<OverlayState, 'none'>;
  /** The player of the expired turn, or of the timed-out round. */
  readonly player: string;
  /** True when the Timeout removed the seat of the player (the second Timeout in a row). */
  readonly seatRemoved: boolean;
  /** The round id of the timed-out round, or `null` with none. */
  readonly roundId: bigint | null;
  /** The reason text of the Stuck state (`stuckText`). */
  readonly stuck: string;
  readonly onNext: () => void;
}

const Waiting = ({ player, children }: { readonly player: string; readonly children: React.ReactNode }): React.JSX.Element => (
  <>
    <p className="font-semibold">
      <span aria-hidden="true">⚠ </span>
      {player}&apos;s turn is expired.
    </p>
    <p className="text-[13px] text-muted-foreground">{children}</p>
  </>
);

/**
 * The dim overlay over the on-turn card when the turn is expired (demo.md *On-turn card*,
 * **Timeout overlay**). Only the state "timed out" has a button. The button sends no message.
 */
export const TimeoutOverlay = ({ state, player, seatRemoved, roundId, stuck, onNext }: TimeoutOverlayProps): React.JSX.Element => (
  <div
    data-testid="timeout-overlay"
    role="status"
    className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-background/85 px-8 text-center"
  >
    {state === 'waiting' ? <Waiting player={player}>The console waits for the Timeout of the maintainer.</Waiting> : null}
    {state === 'stuck' ? (
      <Waiting player={player}>{stuck}</Waiting>
    ) : null}
    {state === 'timedOut' ? (
      <>
        <div className="absolute inset-x-0 top-0">
          <WaitingHeader name={player} roundId={roundId} outcome="timeout" />
        </div>
        <p className="text-base font-semibold">{player} has timed out</p>
        {seatRemoved ? <p className="text-[13px]">{player} leaves the seat</p> : null}
        <Button size="lg" className="mt-2 font-semibold" onClick={onNext}>
          Timed out, next round
        </Button>
      </>
    ) : null}
  </div>
);
