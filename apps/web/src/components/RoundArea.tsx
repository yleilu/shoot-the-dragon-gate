import type { ChainSnapshot, ReadyTableView, TableView } from '@/chain/types';
import { CardFace } from '@/components/CardFace';
import { NextStepLine } from '@/components/NextStepLine';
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
  /** The label of the button that the on-turn card waits for, or `null`. */
  readonly waitLabel: string | null;
}

/**
 * The round area of a table page (demo.md *Round area*): the next step line, the cards, the pot,
 * the seat ring and the round history. It shows no turn deadline.
 */
export const RoundArea = ({ table, snapshot, waitLabel }: RoundAreaProps): React.JSX.Element => {
  const { gate1, gate2, hitCard } = roundCards(table);

  return (
    <section
      aria-label="Round area"
      className="flex min-w-[460px] flex-[3_1_0] flex-col gap-4 rounded-lg border bg-card px-6 py-5"
    >
      <NextStepLine table={table} chainTime={snapshot.chainTime} maintainerState={snapshot.maintainer.state} waitLabel={waitLabel} />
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
          <PotPanel table={table} />
        </div>
        <div aria-hidden="true" className="w-px self-stretch bg-border" />
        <SeatRing table={table} players={snapshot.players} />
      </div>
      <RoundHistory history={table.history} />
    </section>
  );
};
