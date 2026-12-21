import type { ChainSnapshot, ChannelState, ReadyTableView, TableView } from '@/chain/types';
import { isOffline } from '@/game/channel';
import type { Countdown } from '@/game/countdown';
import { CardFace } from '@/components/CardFace';
import { NextStepLine, nextStepText } from '@/components/NextStepLine';
import { PotPanel } from '@/components/PotPanel';
import { RoundHistory } from '@/components/RoundHistory';
import { SeatRing } from '@/components/SeatRing';

interface RoundCards {
  readonly gate1: number | null;
  readonly gate2: number | null;
  readonly hitCard: number | null;
}

/** The cards of the round on turn. With no turn, the cards of the last ended round. */
const roundCards = ({ turn, history }: TableView): RoundCards => {
  if (turn !== null) {
    return { gate1: turn.gate1, gate2: turn.gate2, hitCard: null };
  }
  const last = history.find((entry) => entry.kind === 'round');

  return last === undefined
    ? { gate1: null, gate2: null, hitCard: null }
    : { gate1: last.gate1, gate2: last.gate2, hitCard: last.hitCard };
};

interface RoundAreaProps {
  readonly table: ReadyTableView;
  readonly snapshot: ChainSnapshot;
  /** The turn countdown of the page, or `null` when no turn waits. */
  readonly countdown: Countdown | null;
  /** The table channel of the page in testnet mode, or `null`. The countdown of the page reads the same channel. */
  readonly tableChannel: ChannelState | null;
  /** The label of the button that the on-turn card waits for, or `null`. */
  readonly waitLabel: string | null;
  /** The number of waiting screens after the shown screen (`<K>` of the lag line). */
  readonly screensAfter: number;
}

/**
 * The round area of a table page (demo.md *Round area*): the next step line, the cards, the pot,
 * the seat ring and the round history.
 */
export const RoundArea = ({ table, snapshot, countdown, tableChannel, waitLabel, screensAfter }: RoundAreaProps): React.JSX.Element => {
  const { gate1, gate2, hitCard } = roundCards(table);
  const tableStale = isOffline(tableChannel);
  // WIP not final: docs/specs/demo.md Round area, tracked in P3 — the names of the players of other browsers come in a later task
  const step = nextStepText({
    table,
    countdown,
    mode: snapshot.mode,
    maintainer: snapshot.maintainer,
    shownLabel: waitLabel,
    screensAfter,
    tableChannel,
    names: new Map(snapshot.players.map(({ address, name }) => [address, name])),
  });
  // WIP end: docs/specs/demo.md Round area

  return (
    <section
      aria-label="Round area"
      className="flex min-w-[460px] flex-[3_1_0] flex-col gap-4 rounded-lg border bg-card px-6 py-5"
    >
      <NextStepLine step={step} />
      <div className="flex items-baseline gap-3">
        <h2 className="text-base font-semibold">
          Round #<span className="font-mono">{table.roundId.toString()}</span>
        </h2>
        <span className="text-[13px] text-muted-foreground">
          turn time <span className="font-mono">{table.config.turnTime}</span> s
        </span>
      </div>
      <div className="flex flex-nowrap items-center gap-5">
        <div className="flex min-w-0 flex-[1_1_0] items-center gap-[22px]">
          <div className="flex flex-none gap-2">
            <CardFace testId="gate-1" value={gate1} emptyLabel="gate" />
            <CardFace testId="gate-2" value={gate2} emptyLabel="gate" />
            <CardFace testId="hit-card" value={hitCard} emptyLabel="hit card" />
          </div>
          <PotPanel table={table} stale={tableStale} />
        </div>
        <div aria-hidden="true" className="w-px self-stretch bg-border" />
        <SeatRing table={table} players={snapshot.players} tableStale={tableStale} consoleStale={isOffline(snapshot.consoleChannel)} />
      </div>
      <RoundHistory history={table.history} />
    </section>
  );
};
