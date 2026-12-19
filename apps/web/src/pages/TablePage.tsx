import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import type { PlayerResult, PlayerView, SeatView, TableView } from '@/chain/types';
import { OnTurnCard } from '@/components/OnTurnCard';
import { PlayerRow } from '@/components/PlayerRow';
import type { RowResult } from '@/components/PlayerRow';
import { RoundArea } from '@/components/RoundArea';
import { TestControls } from '@/components/TestControls';
import { lagLine, pendingNotice, waitLabel } from '@/game/card-wait';
import { ackAtom, snapshotAtom } from '@/state/atoms';

interface SeatedPlayer {
  readonly seat: SeatView;
  readonly player: PlayerView;
}

const seatedPlayers = (table: TableView, players: readonly PlayerView[]): readonly SeatedPlayer[] =>
  table.seats.flatMap((seat) => {
    const player = players.find(({ name }) => name === seat.player);

    return player === undefined ? [] : [{ seat, player }];
  });

// The seq of the newest history entry, or 0 before the first entry.
const newestSeq = ({ history }: TableView): number => history[0]?.seq ?? 0;

/**
 * The page of one table (demo.md *Page layout*): the test controls, the round area, the on-turn
 * card, the seated players in seat order and the bench players. The app frame adds the status bar.
 */
export const TablePage = ({ table: address }: { readonly table: string }): React.JSX.Element => {
  const snapshot = useAtomValue(snapshotAtom);
  const [results, setResults] = useState<ReadonlyMap<string, RowResult>>(new Map());
  const [acks, setAcks] = useAtom(ackAtom);
  const table = snapshot.tables.find((view) => view.address === address);
  const acked = acks.get(address);
  const newest = table === undefined ? undefined : newestSeq(table);
  const acknowledge = (seq: number): void => setAcks((previous) => new Map([...previous, [address, seq]]));

  // On the first view of a table, the waiting screens of the entries before it do not show.
  useEffect(() => {
    if (acked === undefined && newest !== undefined) {
      setAcks((previous) => (previous.has(address) ? previous : new Map([...previous, [address, newest]])));
    }
  }, [acked, address, newest, setAcks]);

  if (table === undefined) {
    return <p className="text-sm text-muted-foreground">⚠ The chain has no table at {address}.</p>;
  }
  const notice = acked === undefined ? null : pendingNotice(table.history, acked);
  const lag = acked === undefined ? null : lagLine(table.history, acked, table.roundId);
  const seated = seatedPlayers(table, snapshot.players);
  const bench = snapshot.players.filter(({ name }) => !table.seats.some((seat) => seat.player === name));
  const record = (player: string, result: RowResult): void =>
    setResults((previous) => new Map([...previous, [player, result]]));
  const onAction = (player: string, run: () => Promise<PlayerResult>): void => {
    record(player, null);
    run().then(
      (result) => record(player, result),
      (error: unknown) => {
        console.error('The row action of %s failed: %o', player, error);
      },
    );
  };
  const rowOf = (player: PlayerView, seat: SeatView | null): React.JSX.Element => (
    <PlayerRow
      key={player.name}
      player={player}
      table={table}
      seat={seat}
      result={results.get(player.name) ?? null}
      onAction={onAction}
    />
  );

  return (
    <>
      <TestControls table={table} />
      <div className="flex flex-wrap items-stretch gap-5">
        <RoundArea table={table} snapshot={snapshot} waitLabel={waitLabel(notice)} />
        <OnTurnCard
          table={table}
          snapshot={snapshot}
          notice={notice}
          lag={lag}
          onAcknowledge={acknowledge}
          onSkipToNow={() => acknowledge(newestSeq(table))}
        />
      </div>
      <section aria-labelledby="seated-heading" className="flex flex-col gap-2">
        <h2 id="seated-heading" className="text-base font-semibold">
          Seated players{' '}
          <span className="text-[13px] font-normal text-muted-foreground">
            {table.seats.length} of {table.config.maxSeats} seats · min {table.config.minPlayers}
          </span>
        </h2>
        {seated.map(({ seat, player }) => rowOf(player, seat))}
        <h2 className="mt-4 text-base font-semibold">Bench players</h2>
        {bench.map((player) => rowOf(player, null))}
      </section>
    </>
  );
};
