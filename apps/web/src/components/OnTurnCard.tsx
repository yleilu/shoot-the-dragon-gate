import { useAtom, useAtomValue } from 'jotai';
import { useState } from 'react';
import type { PlayerResult, ChainSnapshot, TableView, TurnView } from '@/chain/types';
import { AdjacentNotice, NoticeRound } from '@/components/AdjacentNotice';
import { BetControls } from '@/components/BetControls';
import { ChoicePicker } from '@/components/ChoicePicker';
import { OutcomeTiles } from '@/components/OutcomeTiles';
import { RemovalNotice } from '@/components/RemovalNotice';
import { TimeoutOverlay } from '@/components/TimeoutOverlay';
import { Button } from '@/components/ui/button';
import { maxBet } from '@/game/bet';
import { lagText, overlayNextPlayer, overlayState } from '@/game/card-wait';
import type { LagLine, WaitingScreen } from '@/game/card-wait';
import { rankOf } from '@/game/cards';
import { formatDgs } from '@/game/format';
import { chainAtom, turnInputAtom } from '@/state/atoms';

// The deadline lock starts when the chain time is this many seconds or less before the turn
// deadline (demo.md *On-turn card*, *Deadline lock*).
const LOCK_SECONDS = 2;

interface OnTurnCardProps {
  readonly table: TableView;
  readonly snapshot: ChainSnapshot;
}

interface TurnBodyProps extends OnTurnCardProps {
  readonly turn: TurnView;
}

const resultText = (result: PlayerResult | null): string => {
  if (result === null) {
    return '';
  }

  return result.ok ? 'ok' : `${'exitCode' in result ? result.exitCode : result.code} ${result.name}`;
};

const Readout = ({ label, testId, value }: { readonly label: string; readonly testId: string; readonly value: string }): React.JSX.Element => (
  <span>
    {label}{' '}
    <span data-testid={testId} className="text-foreground">
      {value}
    </span>
  </span>
);

const TurnBody = ({ table, snapshot, turn }: TurnBodyProps): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const [{ bet, choice }, setInput] = useAtom(turnInputAtom(table.address));
  const [result, setResult] = useState<PlayerResult | null>(null);
  const { address: tableAddress, config, pot, shoeCopy, seats } = table;
  const player = snapshot.players.find(({ name }) => name === turn.player);
  const balance = player === undefined ? 0n : (table.balances.get(player.address) ?? 0n);
  const equalGates = rankOf(turn.gate1) === rankOf(turn.gate2);
  const max = maxBet(pot, balance, equalGates);
  const secondsLeft = Math.max(0, turn.deadline - snapshot.chainTime);
  const locked = secondsLeft <= LOCK_SECONDS;
  const place = seats.findIndex((seat) => seat.seatKey === turn.seatKey) + 1;
  const send = (action: () => Promise<PlayerResult>): void => {
    setResult(null);
    action().then(setResult, (error: unknown) => {
      console.error('The card action of %s failed: %o', turn.player, error);
    });
  };

  return (
    <>
      <header className="flex items-center gap-2.5 border-b px-[18px] py-3.5">
        <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-[#d4d4d8] text-sm font-bold text-[#18181b]">
          {turn.player.slice(0, 1)}
        </span>
        <span className="font-semibold">
          <span data-testid="turn-player">{turn.player}</span>&apos;s turn
        </span>
        <span className="font-mono text-xs text-muted-foreground">seat {place}</span>
        <span className="flex-auto" />
        <span className="font-mono text-[13px]">
          <span data-testid="readout-deadline">{secondsLeft} s</span>{' '}
          <span className="text-muted-foreground">left</span>
        </span>
      </header>
      <div className="flex flex-auto flex-col gap-3.5 px-[18px] py-4">
        <div className="flex justify-between font-mono text-xs text-muted-foreground">
          <Readout label="Balance" testId="readout-balance" value={formatDgs(balance)} />
          <Readout label="Pot" testId="readout-pot" value={formatDgs(pot)} />
          <Readout label="Wallet" testId="readout-wallet" value={player === undefined ? '—' : formatDgs(player.dgs)} />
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
        <div className="mt-auto flex gap-2">
          <Button variant="outline" size="lg" className="flex-[2_1_0]" onClick={() => send(() => chain.pass(turn.player, tableAddress))}>
            Pass
          </Button>
          <Button
            size="lg"
            className="flex-[3_1_0] font-semibold"
            onClick={() => send(() => chain.shoot(turn.player, tableAddress, bet, equalGates ? choice : null))}
          >
            Shoot
          </Button>
        </div>
        <span className="min-h-4 font-mono text-xs">
          {result === null || result.ok ? null : <span aria-hidden="true">⚠ </span>}
          <span data-testid="card-result">{resultText(result)}</span>
        </span>
      </div>
    </>
  );
};

interface OnTurnCardWaitProps extends OnTurnCardProps {
  /** The waiting screen that the card shows until a click, from `pendingNotice`. */
  readonly notice: WaitingScreen | null;
  /** The lag line, from `lagLine`, or `null` when no other screen waits. */
  readonly lag: LagLine | null;
  /** Acknowledges the screen with the `seq`, so that the card moves on. */
  readonly onAcknowledge: (seq: number) => void;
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
export const OnTurnCard = ({ table, snapshot, notice, lag, onAcknowledge, onSkipToNow }: OnTurnCardWaitProps): React.JSX.Element => {
  const { turn, roundId } = table;
  const overlay = overlayState(turn, snapshot.chainTime, snapshot.maintainer, notice);
  const nextPlayer = notice === null ? null : overlayNextPlayer(table.history, notice, turn);
  const acknowledge = (): void => {
    if (notice !== null) {
      onAcknowledge(notice.seq);
    }
  };
  const body = (): React.JSX.Element => {
    if (notice !== null && notice.kind === 'removal') {
      return <RemovalNotice entry={notice} nextPlayer={nextPlayer} onNext={acknowledge} />;
    }
    if (notice !== null) {
      return notice.outcome === 'adjacent' ? <AdjacentNotice entry={notice} onNext={acknowledge} /> : <NoticeRound entry={notice} />;
    }

    return turn === null ? (
      <p className="m-auto p-6 text-sm text-muted-foreground">No turn</p>
    ) : (
      <TurnBody key={roundId.toString()} table={table} snapshot={snapshot} turn={turn} />
    );
  };
  // The timed-out state names the player of the notice. The other states name the player of the expired turn.
  const overlayPlayer = (): string => {
    if (notice !== null && overlay === 'timedOut') {
      return notice.player;
    }

    return turn === null ? '' : turn.player;
  };

  return (
    <article
      data-testid="on-turn-card"
      data-screen-seq={notice === null ? '' : String(notice.seq)}
      aria-label="On-turn card"
      className="flex min-w-[340px] flex-[2_1_0] flex-col overflow-hidden rounded-lg border bg-card"
    >
      {lag === null ? null : <LagBar lag={lag} onSkipToNow={onSkipToNow} />}
      <div className="relative flex flex-auto flex-col">
        <div inert={overlay !== 'none'} className="flex flex-auto flex-col">
          {body()}
        </div>
        {overlay === 'none' ? null : (
          <TimeoutOverlay
            state={overlay}
            player={overlayPlayer()}
            seatRemoved={overlay === 'timedOut' && notice !== null && notice.kind === 'round' && notice.seatRemoved}
            nextPlayer={nextPlayer}
            onNext={acknowledge}
          />
        )}
      </div>
    </article>
  );
};
