import type { ChainSnapshot, ReadyTableView } from '@/chain/types';
import { CountdownTimer } from '@/components/CountdownTimer';
import { Hint } from '@/components/Hint';
import { PendingMark } from '@/components/PendingMark';
import { Readout, TurnHeader } from '@/components/TurnParts';
import type { Countdown } from '@/game/countdown';
import { fillSlots } from '@/game/error-texts';
import { formatDgs, formatDgsOrDash, playerNames } from '@/game/format';
import { ESTIMATED_TIME_HINT } from '@/game/hints';
import { CARD_PENDING_HINT, KIND_NAMES, shownBalance, shownPot, shownSeats } from '@/game/prediction';
import type { ShownTurn } from '@/game/prediction';

interface PredictedTurnBodyProps {
  readonly table: ReadyTableView;
  readonly snapshot: ChainSnapshot;
  readonly turn: Extract<ShownTurn, { kind: 'predicted' }>;
  /** The estimated countdown of the predicted turn, or `null` with none. */
  readonly countdown: Countdown | null;
  /** True while the table channel is offline: the readouts of the table can be old. */
  readonly tableStale: boolean;
  /** True while the console channel is offline: the wallet balance can be old. */
  readonly consoleStale: boolean;
}

/**
 * The turn screen of a predicted turn (demo.md *Predictions*, **Predicted turn**): the header with the pending mark, the
 * estimated time readout and the readouts of the shown copy. It has no gate cards, no bet controls, no High or Low
 * choice, no outcome tiles, no Pass and no Shoot, because the chain did not start the turn yet.
 */
export const PredictedTurnBody = ({ table, snapshot, turn, countdown, tableStale, consoleStale }: PredictedTurnBodyProps): React.JSX.Element => {
  const names = playerNames(snapshot.players);
  const player = snapshot.players.find(({ name }) => name === turn.player);
  const place = shownSeats(table).findIndex((seat) => seat.seatKey === turn.seatKey) + 1;

  return (
    <>
      <TurnHeader player={turn.player} names={names} place={place} mark={<PendingMark hint={CARD_PENDING_HINT} stale={tableStale} testId="pending-card" />}>
        {countdown === null ? null : (
          <Hint text={fillSlots(ESTIMATED_TIME_HINT, { kind: KIND_NAMES[turn.by.kind] })}>
            <CountdownTimer countdown={countdown} testId="readout-deadline" className="text-[13px]" />
          </Hint>
        )}
      </TurnHeader>
      <div className="flex flex-auto flex-col gap-3.5 px-[18px] py-4">
        <div className="flex justify-between font-mono text-xs text-muted-foreground">
          <Readout label="Balance" testId="readout-balance" value={formatDgs(shownBalance(table, player === undefined ? turn.player : player.address))} stale={tableStale} />
          <Readout label="Pot" testId="readout-pot" value={formatDgs(shownPot(table))} stale={tableStale} />
          <Readout
            label="Wallet"
            testId="readout-wallet"
            value={player === undefined ? '—' : formatDgsOrDash(player.dgs)}
            reading={player === undefined || player.dgs === null}
            stale={tableStale || consoleStale}
          />
        </div>
        <p className="text-[13px] text-muted-foreground">
          Waits for the chain to start this turn. The round start gives the gate cards and enables the bet controls, Pass and Shoot.
        </p>
      </div>
    </>
  );
};
