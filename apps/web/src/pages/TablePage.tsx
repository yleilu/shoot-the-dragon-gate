import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect } from 'react';
import { isReady } from '@/chain/ready';
import type { PlayerResult, PlayerView, SeatView, TableView } from '@/chain/types';
import { OnTurnCard } from '@/components/OnTurnCard';
import { PlayerRow, rowPendingKey } from '@/components/PlayerRow';
import type { RowReaction } from '@/components/PlayerRow';
import { ReactionLines } from '@/components/ReactionLines';
import { RoundArea } from '@/components/RoundArea';
import { TestControls } from '@/components/TestControls';
import { Spinner } from '@/components/ui/spinner';
import { TIMEOUT_LABEL, lagLine, pendingNotice, waitLabel } from '@/game/card-wait';
import { isMuted, isOffline } from '@/game/channel';
import { estimatedCountdown, turnCountdown } from '@/game/countdown';
import type { Countdown } from '@/game/countdown';
import { ERROR_TEXTS, FALLBACK_TEXT, fillSlots, refusedReaction } from '@/game/error-texts';
import { playerNames, shortAddress } from '@/game/format';
import { blockedBy, pendingHint, pendingPlayers, predictedTimeoutOf, shownSeats, shownTurn } from '@/game/prediction';
import type { ShownTurn } from '@/game/prediction';
import { sendingReaction, tableActionReaction } from '@/game/reactions';
import type { TableActionInput } from '@/game/reactions';
import { ackAtom, ackRoundAtom, rollbackAcksAtom, actionReactionsAtom, cardKey, chainAtom, pendingKey, predictedAckAtom, pressAtom, pressResultAtom, snapshotAtom, trackPendingAtom } from '@/state/atoms';
import { CLIENT_VERSION, majorMinor } from '@/version';

interface SeatedPlayer {
  readonly seat: SeatView;
  readonly player: PlayerView;
  /** True when no wallet of this browser has the key of the seated player. */
  readonly unknown: boolean;
}

const seatedPlayers = (table: TableView, players: readonly PlayerView[]): readonly SeatedPlayer[] =>
  shownSeats(table).map((seat): SeatedPlayer => {
    const player = players.find(({ name }) => name === seat.player);

    // The table view names a seated player with no wallet here by its raw address (demo.md **Unknown player**).
    return player === undefined
      ? { seat, player: { name: seat.player, address: seat.player, ton: null, dgs: null }, unknown: true }
      : { seat, player, unknown: false };
  });

// WIP not final: docs/specs/demo.md Version mismatch, tracked in M5+ — the page of an out-of-date table shows the mismatch, not the table state
const VERSION_MISMATCH_WHY = (ERROR_TEXTS.find(({ code }) => code === '-1') ?? FALLBACK_TEXT).why;
// The why line of -1 VersionMismatch for a table version, with the MAJOR.MINOR of the table and of the console.
const mismatchText = (tableVersion: string): string =>
  fillSlots(VERSION_MISMATCH_WHY, { tableVersion: majorMinor(tableVersion), consoleVersion: majorMinor(CLIENT_VERSION) });
// WIP end: docs/specs/demo.md Version mismatch

// demo.md *Reactions*, **Table read failure**: the reaction of a table WebSocket that the backend closed with 4001.
const READ_FAILED_REACTION = refusedReaction('R4', 'TableReadFailed', {}, 'testnet');

// The lines of R4 TableReadFailed, or nothing while the last read of the table did not fail.
const readFailedLines = ({ readFailed }: TableView): React.JSX.Element | null =>
  readFailed ? <ReactionLines reaction={READ_FAILED_REACTION} testId="table-read-failed" className="rounded-lg border border-dashed px-4 py-3" /> : null;

// demo.md *Page layout*, **Table page before its first state**: the page of a table that the console did not read yet.
const ReadingTable = ({ address }: { readonly address: string }): React.JSX.Element => (
  <p data-testid="table-reading" className="flex items-center gap-2 text-sm text-muted-foreground">
    <Spinner aria-hidden="true" role={undefined} aria-label={undefined} />
    Reading table {shortAddress(address)}…
  </p>
);

// No acknowledged predicted Timeout.
const NO_ROUNDS: ReadonlySet<bigint> = new Set();

// The seq of the newest history entry, or 0 before the first entry.
const newestSeq = ({ history }: TableView): number => history[0]?.seq ?? 0;

/**
 * The page of one table (demo.md *Page layout*): the test controls, the round area, the on-turn
 * card, the seated players in seat order and the bench players. The app frame adds the status bar.
 */
export const TablePage = ({ table: address }: { readonly table: string }): React.JSX.Element => {
  const snapshot = useAtomValue(snapshotAtom);
  const chain = useAtomValue(chainAtom);
  const reactions = useAtomValue(actionReactionsAtom);
  const press = useSetAtom(pressAtom);
  const pressResult = useSetAtom(pressResultAtom);
  const [acks, setAcks] = useAtom(ackAtom);
  const predictedAcks = useAtomValue(predictedAckAtom);
  const ackRound = useSetAtom(ackRoundAtom);
  const handleRollbacks = useSetAtom(rollbackAcksAtom);
  const trackPending = useSetAtom(trackPendingAtom);
  const table = snapshot.tables.find((view) => view.address === address);
  const acked = acks.get(address);
  // In testnet mode, the first state message of a table gives its config and its recent events
  // together. So the first view waits for a ready table before it marks the entries as seen.
  const newest = table === undefined || !isReady(table) ? undefined : newestSeq(table);
  const acknowledge = (seq: number): void => setAcks((previous) => new Map([...previous, [address, seq]]));

  // Each new rollback of a predicted Timeout cancels the acknowledgment of its round one time (demo.md *Predictions*, **Predicted Timeout**).
  const rollbacks = table?.rollbacks;
  useEffect(() => {
    if (rollbacks !== undefined) {
      handleRollbacks(address, rollbacks);
    }
  }, [address, rollbacks, handleRollbacks]);

  // On the first view of a table, the waiting screens of the entries before it do not show.
  useEffect(() => {
    if (acked === undefined && newest !== undefined) {
      setAcks((previous) => (previous.has(address) ? previous : new Map([...previous, [address, newest]])));
    }
  }, [acked, address, newest, setAcks]);

  // The chain has no such table only after the first lobby table list: before it, the table can still come.
  if (table === undefined) {
    return snapshot.connecting ? <ReadingTable address={address} /> : <p className="text-sm text-muted-foreground">⚠ The chain has no table at {address}.</p>;
  }
  if (table.read === 'reading') {
    return (
      <>
        {readFailedLines(table)}
        <ReadingTable address={address} />
      </>
    );
  }
  const ackedRounds = predictedAcks.get(address) ?? NO_ROUNDS;
  const notice = acked === undefined ? null : pendingNotice(table.history, acked, ackedRounds);
  const lag = acked === undefined ? null : lagLine(table.history, acked, table.roundId, ackedRounds);
  // The predicted Timeout of the turn screen, until the click of the tester (demo.md *Predictions*, **Predicted Timeout**).
  const predicted =
    notice === null && table.turn !== null && !ackedRounds.has(table.roundId) ? predictedTimeoutOf(table, table.roundId, table.turn.player) : null;
  // The table channel of this render. The countdown and the Next step line both read it, so they agree on an offline table.
  const tableChannel = snapshot.tableChannels.get(address) ?? null;
  // The one countdown of this render: the row, the Next step line and the turn screen read it (demo.md **Turn countdown**).
  const tableStale = isMuted(tableChannel);
  const consoleStale = isMuted(snapshot.consoleChannel);
  // The confirmed countdown shows the offline text "≤ <s> s left" only while the channel is offline, not while it is paused.
  const tableOffline = isOffline(tableChannel);
  // The shown turn: the confirmed turn, or the predicted turn with its estimated deadline (demo.md *Predictions*, **Shown copy**).
  const shown = shownTurn(table);
  const countdownOf = (turn: ShownTurn | null): Countdown | null =>
    turn === null ? null : turn.kind === 'confirmed' ? turnCountdown(turn.turn, snapshot.chainTime, tableOffline) : estimatedCountdown(turn.deadline, snapshot.chainTime, tableStale);
  const countdown = countdownOf(shown);
  // The turn of the card: the confirmed turn while the overlay of a predicted Timeout waits, else the shown turn
  // (demo.md *Predictions*, **Predicted Timeout**, step 1). The card countdown follows it.
  const cardTurn: ShownTurn | null = predicted !== null && table.turn !== null ? { kind: 'confirmed', turn: table.turn } : shown;
  const cardCountdown = countdownOf(cardTurn);
  const pending = pendingPlayers(table, playerNames(snapshot.players));
  const hintOfPending = pendingHint(table);
  const seated = seatedPlayers(table, snapshot.players);
  const bench = snapshot.players.filter(({ name }) => !shownSeats(table).some((seat) => seat.player === name));
  const rowKey = (player: string): string => pendingKey('row', address, player);
  const record = ({ input, reaction }: RowReaction): void => {
    press(rowKey(input.player), input, reaction);
  };
  // The values of a reaction come from the snapshot after the result (demo.md *Reactions*). The
  // control of the action is pending until the final result (**Pending actions**).
  const onAction = (input: TableActionInput, run: () => Promise<PlayerResult>): void => {
    const pressed = press(rowKey(input.player), input, sendingReaction());
    const result = run().then((accepted) => chain.settle(address, accepted));
    trackPending(rowPendingKey(address, input), result);
    result.then(
      (settled) => pressResult(rowKey(input.player), pressed, tableActionReaction(settled, input, chain.snapshot(), address)),
      (error: unknown) => {
        console.error('The row action of %s failed: %o', input.player, error);
      },
    );
  };
  const ready = isReady(table) ? table : null;
  // The card shows a confirmed turn screen only when no waiting screen shows and the shown turn is not a predicted turn.
  // Then the row shows no reaction of that screen.
  const cardShowsTurn = notice === null && cardTurn !== null && cardTurn.kind === 'confirmed';
  const shownCardKey = cardShowsTurn && ready !== null && ready.turn !== null ? cardKey(address, ready.roundId, ready.turn.player) : null;
  const stateArea =
    ready === null ? (
      <p data-testid="table-state" className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
        not ready
      </p>
    ) : (
      <div className="flex flex-wrap items-stretch gap-5">
        <RoundArea table={ready} snapshot={snapshot} countdown={countdown} tableChannel={tableChannel} waitLabel={predicted === null ? waitLabel(notice) : TIMEOUT_LABEL} screensAfter={lag?.left ?? 0} />
        <OnTurnCard
          table={table}
          snapshot={snapshot}
          turn={cardTurn}
          countdown={cardCountdown}
          tableStale={tableStale}
          consoleStale={consoleStale}
          notice={notice}
          predicted={predicted}
          lag={lag}
          onAcknowledge={acknowledge}
          onAcknowledgeRound={(roundId) => ackRound(address, roundId)}
          onSkipToNow={() => acknowledge(newestSeq(table))}
        />
      </div>
    );
  // WIP not final: docs/specs/demo.md Version mismatch, tracked in M5+ — the page of an out-of-date table shows the mismatch, not the table state
  const mismatch =
    table.outOfDateVersion === null ? null : (
      <p data-testid="table-mismatch" className="rounded-lg border border-dashed px-4 py-3 text-sm text-foreground">
        <span aria-hidden="true">⚠ </span>
        {mismatchText(table.outOfDateVersion)}
      </p>
    );
  const tableArea = mismatch !== null ? mismatch : stateArea;
  // WIP end: docs/specs/demo.md Version mismatch
  const rowOf = (player: PlayerView, seat: SeatView | null, unknown = false): React.JSX.Element => (
    <PlayerRow
      key={player.name}
      player={player}
      table={table}
      seat={seat}
      reaction={reactions.get(rowKey(player.name)) ?? null}
      onAction={onAction}
      onRefuse={record}
      countdown={countdown}
      tableStale={tableStale}
      consoleStale={consoleStale}
      shownCardKey={shownCardKey}
      unknown={unknown}
      pendingHint={pending.has(player.name) ? hintOfPending : null}
      blocked={{ seat: blockedBy(table, player.name, seat === null ? 'join' : 'leave'), withdraw: blockedBy(table, player.name, 'withdraw') }}
    />
  );

  return (
    <>
      <TestControls table={table} />
      {readFailedLines(table)}
      {tableArea}
      <section aria-labelledby="seated-heading" className="flex flex-col gap-2">
        <h2 id="seated-heading" className="text-base font-semibold">
          Seated players{' '}
          {ready === null ? null : (
            <span className="text-[13px] font-normal text-muted-foreground">
              {shownSeats(ready).length} of {ready.config.maxSeats} seats · min {ready.config.minPlayers}
            </span>
          )}
        </h2>
        {seated.map(({ seat, player, unknown }) => rowOf(player, seat, unknown))}
        <h2 className="mt-4 text-base font-semibold">Bench players</h2>
        {bench.map((player) => rowOf(player, null))}
      </section>
    </>
  );
};
