import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { isReady } from '@/chain/ready';
import type { ChainSnapshot, PlayerResult, PredictedMessageView, ReadyTableView, TableView, TurnView } from '@/chain/types';
import { AdjacentNotice, NoticeRound } from '@/components/AdjacentNotice';
import { BetControls } from '@/components/BetControls';
import { ChoicePicker } from '@/components/ChoicePicker';
import { CountdownTimer } from '@/components/CountdownTimer';
import { Hint } from '@/components/Hint';
import { OutcomeTiles } from '@/components/OutcomeTiles';
import { PendingButton } from '@/components/PendingButton';
import { PredictedTurnBody } from '@/components/PredictedTurnBody';
import { ReactionLines } from '@/components/ReactionLines';
import { RemovalNotice } from '@/components/RemovalNotice';
import { TimeoutOverlay } from '@/components/TimeoutOverlay';
import { Readout, TurnHeader } from '@/components/TurnParts';
import { Button } from '@/components/ui/button';
import { maxBet } from '@/game/bet';
import { lagText, overlayState, stuckText } from '@/game/card-wait';
import type { LagLine, OverlayState, WaitingScreen } from '@/game/card-wait';
import { rankOf } from '@/game/cards';
import type { Countdown } from '@/game/countdown';
import { formatDgs, formatDgsOrDash, playerLabel, playerNames } from '@/game/format';
import { TIME_READOUT_HINT, hintOf } from '@/game/hints';
import { CARD_PENDING_HINT, shownSeats } from '@/game/prediction';
import type { ShownTurn } from '@/game/prediction';
import { sendingReaction, tableActionReaction } from '@/game/reactions';
import type { Reaction, TableActionInput } from '@/game/reactions';
import { actionReactionsAtom, cardKey, chainAtom, pendingAtom, pendingKey, pressAtom, pressResultAtom, trackPendingAtom, turnInputAtom } from '@/state/atoms';

/**
 * The key of Pass or Shoot of one screen of the on-turn card in `pendingAtom`: the table, the round
 * and the player of the screen, with the action (demo.md *Reactions*, **Card actions and a new screen**).
 */
const cardPendingKey = (table: string, roundId: bigint, player: string, action: TableActionInput['action']): string =>
  pendingKey(cardKey(table, roundId, player), action);

// The deadline lock starts when the chain time is this many seconds or less before the turn
// deadline (demo.md *On-turn card*, *Deadline lock*).
const LOCK_SECONDS = 2;

interface OnTurnCardProps {
  readonly table: TableView;
  readonly snapshot: ChainSnapshot;
  /** The turn countdown of the table, or `null` when no turn waits. */
  readonly countdown: Countdown | null;
  /** True while the table channel is offline: the readouts of the table can be old. */
  readonly tableStale: boolean;
  /** True while the console channel is offline: the wallet balance can be old. */
  readonly consoleStale: boolean;
}

/** Runs one action of the card and records its reaction. */
type CardAct = (input: TableActionInput, run: () => Promise<PlayerResult>) => void;

interface TurnBodyProps extends OnTurnCardProps {
  readonly table: ReadyTableView;
  readonly turn: TurnView;
  /** The reaction to the last action of the card. It stays until the next action of the card. */
  readonly reaction: Reaction | null;
  readonly onAct: CardAct;
  /**
   * The state of the Timeout overlay over the turn. In the states Waiting and Stuck, only Pass, Shoot and their
   * reaction stay reachable. In the state Timed out, the overlay covers them too.
   */
  readonly overlay: OverlayState;
}

const TurnBody = ({ table, snapshot, turn, countdown, tableStale, consoleStale, reaction, onAct, overlay }: TurnBodyProps): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const pending = useAtomValue(pendingAtom);
  const [{ bet, choice }, setInput] = useAtom(turnInputAtom(table.address));
  // The round id of this turn screen. Shoot and Pass carry it (demo.md *Console refusals*, kind 3).
  const { address: tableAddress, config, pot, shoeCopy, roundId } = table;
  const player = snapshot.players.find(({ name }) => name === turn.player);
  const names = playerNames(snapshot.players);
  // A player on turn with no wallet here has a key that is not in this browser (demo.md **Unknown player**).
  // The balance comes from the state of the table for each player.
  // With unreadable stored keys, the hint of the unreadable keys comes first (demo.md *Disabled controls*).
  const unknownHint =
    player !== undefined
      ? null
      : chain.testKeys?.unreadable === true
        ? hintOf('unreadableKeys')
        : hintOf('unknownPlayer', { onTurn: playerLabel(turn.player, names) });
  const balance = table.balances.get(player === undefined ? turn.player : player.address) ?? 0n;
  const equalGates = rankOf(turn.gate1) === rankOf(turn.gate2);
  const max = maxBet(pot, balance, equalGates);
  const locked = countdown !== null && countdown.seconds <= LOCK_SECONDS;
  // The place of the seat in the shown copy. While the overlay of a predicted Timeout covers a confirmed turn whose seat the
  // shown copy removed, the confirmed copy gives the place.
  const onTurnSeat = ({ seatKey }: { readonly seatKey: number }): boolean => seatKey === turn.seatKey;
  const shownPlace = shownSeats(table).findIndex(onTurnSeat);
  const place = (shownPlace === -1 ? table.seats.findIndex(onTurnSeat) : shownPlace) + 1;
  const covered = overlay !== 'none';

  return (
    <>
      <TurnHeader player={turn.player} names={names} place={place} inert={covered}>
        {countdown === null ? null : (
          // In testnet mode, the time readout has a hint (demo.md *On-turn card*, **Readouts**).
          <Hint text={snapshot.mode === 'testnet' ? TIME_READOUT_HINT : null}>
            {countdown.expired ? (
              <span data-testid="readout-deadline" className="text-[13px]">
                ⚠ turn expired
              </span>
            ) : (
              <CountdownTimer countdown={countdown} testId="readout-deadline" className="text-[13px]" />
            )}
          </Hint>
        )}
      </TurnHeader>
      <div className="flex flex-auto flex-col gap-3.5 px-[18px] py-4">
        <div inert={covered} className="contents">
          <div className="flex justify-between font-mono text-xs text-muted-foreground">
            <Readout label="Balance" testId="readout-balance" value={formatDgs(balance)} stale={tableStale} />
            <Readout label="Pot" testId="readout-pot" value={formatDgs(pot)} stale={tableStale} />
            <Readout
              label="Wallet"
              testId="readout-wallet"
              value={player === undefined ? '—' : formatDgsOrDash(player.dgs)}
              reading={player === undefined || player.dgs === null}
              stale={tableStale || consoleStale}
            />
          </div>
          <BetControls
            blind={config.blind}
            pot={pot}
            max={max}
            bet={bet}
            locked={locked}
            onBet={(amount) => setInput({ bet: amount, choice })}
          />
          {equalGates ? (
            <ChoicePicker
              gateRank={rankOf(turn.gate1)}
              choice={choice}
              locked={locked}
              onChoice={(side) => setInput({ bet, choice: side })}
            />
          ) : null}
          <OutcomeTiles gate1={turn.gate1} gate2={turn.gate2} shoeCopy={shoeCopy} bet={bet} choice={choice} />
        </div>
        {/* Above the Timeout overlay: the table checks the turn deadline of Pass and Shoot (demo.md *Misuse cases* 15). */}
        <div className={`relative mt-auto flex flex-col gap-2 bg-card${overlay === 'timedOut' ? '' : ' z-20'}`}>
          <div className="flex gap-2">
            <PendingButton
              variant="outline"
              size="lg"
              hintClassName="flex flex-[2_1_0]"
              hint={unknownHint}
              className="flex-auto"
              pending={pending.has(cardPendingKey(tableAddress, roundId, turn.player, 'Pass'))}
              onClick={() => onAct({ player: turn.player, action: 'Pass' }, () => chain.pass(turn.player, tableAddress, roundId))}
            >
              Pass
            </PendingButton>
            <PendingButton
              size="lg"
              hintClassName="flex flex-[3_1_0]"
              hint={unknownHint}
              className="flex-auto font-semibold"
              pending={pending.has(cardPendingKey(tableAddress, roundId, turn.player, 'Shoot'))}
              onClick={() =>
                onAct({ player: turn.player, action: 'Shoot', bet }, () =>
                  chain.shoot(turn.player, tableAddress, bet, equalGates ? choice : null, roundId),
                )
              }
            >
              Shoot
            </PendingButton>
          </div>
          <ReactionLines reaction={reaction} testId="card-result" className="min-h-4" />
        </div>
      </div>
    </>
  );
};

interface OnTurnCardWaitProps extends OnTurnCardProps {
  /** The waiting screen that the card shows until a click, from `pendingNotice`. */
  readonly notice: WaitingScreen | null;
  /** The lag line, from `lagLine`, or `null` when no other screen waits. */
  readonly lag: LagLine | null;
  /** The predicted Timeout of the turn screen that the tester did not acknowledge, or `null`. */
  readonly predicted: PredictedMessageView | null;
  /**
   * The turn of the card: the confirmed turn while the overlay of a predicted Timeout waits, else the shown turn
   * (demo.md *Predictions*, **Predicted Timeout**, step 1). Only a confirmed turn has a turn deadline and actions.
   */
  readonly turn: ShownTurn | null;
  /** Acknowledges the screen with the `seq`, so that the card moves on. */
  readonly onAcknowledge: (seq: number) => void;
  /** Acknowledges the predicted Timeout of the round, so that the card moves on. */
  readonly onAcknowledgeRound: (roundId: bigint) => void;
  /** Drops the shown screen and each waiting screen at once. */
  readonly onSkipToNow: () => void;
}

const LagBar = ({ lag, onSkipToNow }: { readonly lag: LagLine; readonly onSkipToNow: () => void }): React.JSX.Element => (
  <div className="relative z-20 flex items-center gap-2.5 border-b bg-secondary px-[18px] py-2 text-[13px]">
    <span aria-hidden="true">⚠</span>
    <span data-testid="lag-line">{lagText(lag)}</span>
    <span className="flex-auto" />
    <Button variant="outline" size="sm" onClick={onSkipToNow}>
      Skip to now
    </Button>
  </div>
);

/**
 * The on-turn card of a table page (demo.md *On-turn card*): the readouts, the bet controls, the
 * High or Low choice, the outcome tiles, and Pass and Shoot of the player on turn. After a Shoot or
 * a Pass, it shows the next player on turn by itself. After a round with adjacent gates, after a
 * Timeout and after a seat removal at a turn start, it waits for a click. A dim overlay covers it
 * while the turn is expired. The lag line at its top skips the waiting screens.
 */
export const OnTurnCard = ({ table, snapshot, turn: shown, countdown, tableStale, consoleStale, notice, predicted, lag, onAcknowledge, onAcknowledgeRound, onSkipToNow }: OnTurnCardWaitProps): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const trackPending = useSetAtom(trackPendingAtom);
  const press = useSetAtom(pressAtom);
  const pressResult = useSetAtom(pressResultAtom);
  const { roundId } = table;
  const names = playerNames(snapshot.players);
  const cardTurn = shown !== null && shown.kind === 'confirmed' ? shown.turn : null;
  // The reaction of the card lives in the store, so that it stays over a page change (demo.md *Reactions*).
  // The card reads only the key of its shown screen: its table, its round and the player on turn.
  const shownCardKey = cardTurn === null ? null : cardKey(table.address, roundId, cardTurn.player);
  const reactions = useAtomValue(actionReactionsAtom);
  const sent = shownCardKey === null ? undefined : reactions.get(shownCardKey);
  const reaction = sent === undefined ? null : sent.reaction;
  // The values of a reaction come from the snapshot after the result (demo.md *Reactions*). The
  // button of the action is pending until the final result (**Pending actions**).
  const act: CardAct = (input, run) => {
    const key = cardKey(table.address, roundId, input.player);
    const pressed = press(key, input, sendingReaction());
    const result = run().then((accepted) => chain.settle(table.address, accepted));
    trackPending(cardPendingKey(table.address, roundId, input.player, input.action), result);
    result.then(
      (settled) => pressResult(key, pressed, tableActionReaction(settled, input, chain.snapshot(), table.address)),
      (error: unknown) => {
        console.error('The card action of %s failed: %o', input.player, error);
      },
    );
  };
  // The Timeout overlay never covers a predicted turn: it has no turn deadline (demo.md *Predictions*, **Predicted turn**).
  const overlay = overlayState(cardTurn, snapshot.chainTime, snapshot.maintainer, table.timeoutFailing, notice, predicted);
  const acknowledge = (): void => {
    if (notice !== null) {
      onAcknowledge(notice.seq);
    } else if (predicted !== null) {
      onAcknowledgeRound(predicted.roundId);
    }
  };
  const body = (): React.JSX.Element => {
    if (notice !== null && notice.kind === 'removal') {
      return <RemovalNotice entry={notice} names={names} onNext={acknowledge} />;
    }
    if (notice !== null) {
      return notice.outcome === 'adjacent' ? <AdjacentNotice entry={notice} names={names} onNext={acknowledge} /> : <NoticeRound entry={notice} names={names} header={false} />;
    }

    if (shown === null || !isReady(table)) {
      return <p className="m-auto p-6 text-sm text-muted-foreground">No turn</p>;
    }

    return shown.kind === 'predicted' ? (
      <PredictedTurnBody table={table} snapshot={snapshot} turn={shown} countdown={countdown} tableStale={tableStale} consoleStale={consoleStale} />
    ) : (
      <TurnBody
        key={roundId.toString()}
        table={table}
        snapshot={snapshot}
        turn={shown.turn}
        countdown={countdown}
        tableStale={tableStale}
        consoleStale={consoleStale}
        reaction={reaction}
        onAct={act}
        overlay={overlay}
      />
    );
  };
  // The timed-out state names the player of the notice. The other states name the player of the expired turn.
  const overlayPlayer = (): string => {
    if (notice !== null && overlay === 'timedOut') {
      return playerLabel(notice.player, names);
    }

    return cardTurn === null ? '' : playerLabel(cardTurn.player, names);
  };

  return (
    <article
      data-testid="on-turn-card"
      data-screen-seq={notice === null ? '' : String(notice.seq)}
      aria-label="On-turn card"
      className={`flex min-w-[340px] flex-[2_1_0] flex-col overflow-hidden rounded-lg border bg-card${notice === null ? '' : ' border-dashed'}`}
    >
      {lag === null ? null : <LagBar lag={lag} onSkipToNow={onSkipToNow} />}
      <div className="relative flex flex-auto flex-col">
        {/* The "Timed out" overlay makes the body inert. In the states Waiting and Stuck, a turn screen keeps Pass and Shoot reachable (demo.md *Misuse cases* 15). */}
        <div inert={overlay === 'timedOut'} className="flex flex-auto flex-col">
          {body()}
        </div>
        {overlay === 'none' ? null : (
          <TimeoutOverlay
            state={overlay}
            player={overlayPlayer()}
            seatRemoved={
              overlay === 'timedOut' &&
              ((notice !== null && notice.kind === 'round' && notice.seatRemoved) ||
                (predicted !== null && !shownSeats(table).some((seat) => seat.player === predicted.player)))
            }
            roundId={notice !== null && notice.kind === 'round' ? notice.roundId : (predicted?.roundId ?? null)}
            stuck={stuckText(snapshot.mode, snapshot.maintainer, table.timeoutFailing)}
            stale={tableStale}
            pendingHint={predicted === null ? null : CARD_PENDING_HINT}
            onNext={acknowledge}
          />
        )}
      </div>
    </article>
  );
};
