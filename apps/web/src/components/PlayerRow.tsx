import { useAtomValue } from 'jotai';
import { useState } from 'react';
import type { PlayerResult, PlayerView, SeatView, TableView } from '@/chain/types';
import { BalanceReadout } from '@/components/BalanceReadout';
import { CountdownTimer } from '@/components/CountdownTimer';
import { MoveDgsPopover } from '@/components/MoveDgsPopover';
import type { Direction } from '@/components/MoveDgsPopover';
import { PendingButton } from '@/components/PendingButton';
import { ReactionLines } from '@/components/ReactionLines';
import { StaleValue } from '@/components/StaleValue';
import { Button } from '@/components/ui/button';
import { rankOf } from '@/game/cards';
import type { Countdown } from '@/game/countdown';
import { formatDgs, shortAddress } from '@/game/format';
import { hintOf } from '@/game/hints';
import { joinShortAmount } from '@/game/reactions';
import type { Reaction, TableActionInput } from '@/game/reactions';
import { cn } from '@/lib/utils';
import { actionReactionsAtom, cardReactionsOf, chainAtom, pendingAtom, pendingKey, turnInputAtom } from '@/state/atoms';

/** The reaction to the last action of a row, with the action that caused it. */
export interface RowReaction {
  readonly input: TableActionInput;
  readonly reaction: Reaction;
}

interface PlayerRowProps {
  readonly player: PlayerView;
  readonly table: TableView;
  /** The seat of the player, or `null` for a bench player. */
  readonly seat: SeatView | null;
  /** The reaction to the last action of the row, or `null` before the first action. */
  readonly reaction: RowReaction | null;
  /** Runs one action of the row and records its reaction. */
  readonly onAction: (input: TableActionInput, run: () => Promise<PlayerResult>) => void;
  /** Records the reaction to a console refusal of the Move DGS popover, which sends nothing. */
  readonly onRefuse: (reaction: RowReaction) => void;
  /** The turn countdown of the table, or `null` when no turn waits. Only the row on turn shows it. */
  readonly countdown: Countdown | null;
  /** True while the table channel is offline: the balance of the table can be old. */
  readonly tableStale: boolean;
  /** True while the console channel is offline: the wallet balance can be old. */
  readonly consoleStale: boolean;
  /** The key of the turn screen that the on-turn card shows, or `null` when it shows a waiting screen or none. */
  readonly shownCardKey: string | null;
  /** True for a seated player whose key is not in this browser: `player.name` is the raw address (demo.md *Page layout*, **Unknown player**). */
  readonly unknown?: boolean;
}

// demo.md *Reaction layout*: the result area has the same place and the same width in each row, so
// a reaction of any length moves no other part of the row. The parts align at the top of the row, so
// a taller reaction makes the row taller and moves no part down. The controls are in a band of
// CONTROL_BAND, the height of the name and the address, so they share one centre line with the
// avatar. The padding puts the first line of the reaction on that centre line too. The left part of
// the row wraps when it has no room, and the right part keeps its place.
const CONTROL_BAND = 'flex h-9 items-center gap-3';
const RESULT_AREA = 'w-[220px] pt-2.5';

const POPOVER_ACTIONS: ReadonlySet<string> = new Set(['Deposit', 'Withdraw']);

/**
 * The key of an action control of a player row in `pendingAtom`.
 *
 * @param table - The raw address of the table.
 * @param input - The player and the action.
 */
export const rowPendingKey = (table: string, { player, action }: Pick<TableActionInput, 'player' | 'action'>): string =>
  pendingKey('row', table, player, action);

/**
 * The skip mark of a seated player with a pending skip (demo.md *Skip mark*). Its hint shows the
 * amount that the player needs: one blind less the player balance.
 */
const SkipMark = ({ needed }: { readonly needed: bigint }): React.JSX.Element => (
  <span
    data-testid="skip-mark"
    title={needed > 0n ? `Deposit ${formatDgs(needed)} DGS or more` : 'The player balance covers one blind'}
    className="rounded-md border border-[var(--acc-line)] px-2 py-0.5 text-xs"
  >
    <span aria-hidden="true">⚠ </span>
    Turn skipped. Deposit to one blind or more before the next turn, else the table removes the seat.
  </span>
);

/**
 * The row of one player on a table page: the balance readout, the Move DGS buttons and the actions Join, Leave,
 * Shoot and Pass. Each action goes to the table, and the table checks it (principle 1).
 */
export const PlayerRow = ({ player, table, seat, reaction, onAction, onRefuse, countdown, tableStale, consoleStale, shownCardKey, unknown = false }: PlayerRowProps): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const pending = useAtomValue(pendingAtom);
  // The result area also shows the reaction of an action of the on-turn card of this player (demo.md *Reactions*).
  const cardReactions = cardReactionsOf(useAtomValue(actionReactionsAtom), table.address, player.name, shownCardKey);
  const { bet, choice } = useAtomValue(turnInputAtom(table.address));
  const { name, address, dgs } = player;
  const { turn } = table;
  const onTurn = turn !== null && turn.player === name;
  const equalGates = turn !== null && rankOf(turn.gate1) === rankOf(turn.gate2);
  const run = (input: Omit<TableActionInput, 'player'>, action: () => Promise<PlayerResult>): void =>
    onAction({ player: name, ...input }, action);
  const popoverReaction = (): Reaction | null =>
    reaction === null || !POPOVER_ACTIONS.has(reaction.input.action) ? null : reaction.reaction;
  const place = seat === null ? null : table.seats.indexOf(seat) + 1;
  const balance = table.balances.get(address) ?? 0n;
  // A table that is not ready takes no action of a player (demo.md *Table not ready*).
  // In testnet mode, a player wallet with keys that the console cannot read sends nothing (demo.md *Disabled controls*).
  const label = unknown ? shortAddress(name) : name;
  const hint = chain.testKeys?.unreadable === true ? hintOf('unreadableKeys') : table.ready ? null : hintOf('notReady');
  const [moveOpen, setMoveOpen] = useState<Direction | null>(null);
  // The fix button of 1203 opens the popover in Deposit with the short amount, and sends nothing.
  const short = reaction === null ? null : joinShortAmount(reaction.reaction);
  const [fixPreset, setFixPreset] = useState<{ readonly direction: Direction; readonly amount: string } | null>(null);
  const isPending = (action: TableActionInput['action']): boolean => pending.has(rowPendingKey(table.address, { player: name, action }));

  return (
    <div
      data-testid={seat === null ? `bench-row-${name}` : `seated-row-${name}`}
      className={cn(
        'flex items-start gap-3.5 rounded-lg border px-4 py-2.5',
        seat === null ? 'border-dashed' : 'bg-card',
        onTurn && 'border-[var(--acc-line)]',
      )}
    >
      <div className="flex min-w-0 flex-auto flex-wrap items-center gap-3.5">
        <span className="w-[18px] font-mono text-[13px] text-muted-foreground">{place === null ? '' : place}</span>
        <div
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-md bg-[#d4d4d8] text-sm font-bold text-[#18181b]"
        >
          {label.slice(0, 1)}
        </div>
        <div className="flex min-w-[120px] flex-col">
          <span className="text-sm font-semibold">{label}</span>
          <span className="max-w-28 truncate font-mono text-xs text-muted-foreground" title={address}>
            {address}
          </span>
        </div>
        {seat === null ? null : (
          <span className="rounded-md bg-[#222226] px-2 py-0.5 text-xs text-muted-foreground">
            blind {seat.paid ? 'paid' : 'due'} · Timeouts <span className="font-mono">{seat.timeoutCount}</span>
          </span>
        )}
        {onTurn && countdown !== null ? (
          <span data-testid="turn-label" className="rounded-md border border-[var(--acc-line)] px-2 py-0.5 text-xs">
            on turn · {countdown.expired ? <span>⚠ turn expired</span> : <CountdownTimer countdown={countdown} />}
          </span>
        ) : null}
        {seat !== null && table.config !== null && table.skipMarks.has(name) ? <SkipMark needed={table.config.blind - balance} /> : null}
      </div>
      <div className="flex shrink-0 items-start gap-3.5">
        {unknown ? (
          // The console cannot sign for this wallet: the row shows the player balance and no action (demo.md **Unknown player**).
          <div className={CONTROL_BAND}>
            <StaleValue stale={tableStale}>
              <span className="font-mono text-[13px]">
                <span className="text-muted-foreground">balance</span> <span data-testid={`table-balance-${name}`}>{formatDgs(balance)}</span>
              </span>
            </StaleValue>
          </div>
        ) : (
          <div className={CONTROL_BAND}>
            <BalanceReadout name={name} ton={player.ton} dgs={dgs} balance={balance} consoleStale={consoleStale} tableStale={tableStale} />
            <MoveDgsPopover
              name={name}
              dgs={dgs}
              balance={balance}
              blind={table.config === null ? null : table.config.blind}
              seated={seat !== null}
              hint={hint}
              pending={{ Deposit: isPending('Deposit'), Withdraw: isPending('Withdraw') }}
              reaction={popoverReaction()}
              open={moveOpen}
              onOpenChange={(next) => {
                // Each open by a row button or a close clears the preset (demo.md *Move DGS popover*).
                setFixPreset(null);
                setMoveOpen(next);
              }}
              preset={fixPreset}
              onSend={(direction, amount) =>
                run({ action: direction, amount, before: balance }, () => (direction === 'Deposit' ? chain.deposit(name, table.address, amount) : chain.withdraw(name, table.address, amount)))
              }
              onRefuse={(direction, refused) => onRefuse({ input: { player: name, action: direction }, reaction: refused })}
            />
            <div className="flex gap-1.5">
              <PendingButton
                variant="outline"
                size="sm"
                pending={isPending('Join')}
                hint={hint}
                onClick={() => run({ action: 'Join' }, () => chain.join(name, table.address))}
              >
                Join
              </PendingButton>
              <PendingButton
                variant="outline"
                size="sm"
                pending={isPending('Leave')}
                hint={hint}
                onClick={() => run({ action: 'Leave' }, () => chain.leave(name, table.address))}
              >
                Leave
              </PendingButton>
              <PendingButton
                variant="outline"
                size="sm"
                pending={isPending('Shoot')}
                hint={hint}
                onClick={() => run({ action: 'Shoot', bet }, () => chain.shoot(name, table.address, bet, equalGates ? choice : null))}
              >
                Shoot
              </PendingButton>
              <PendingButton
                variant="outline"
                size="sm"
                pending={isPending('Pass')}
                hint={hint}
                onClick={() => run({ action: 'Pass' }, () => chain.pass(name, table.address))}
              >
                Pass
              </PendingButton>
            </div>
          </div>
        )}
        <div className={cn('flex flex-col gap-1', RESULT_AREA)}>
          <ReactionLines
            reaction={reaction === null ? null : reaction.reaction}
            testId={`row-result-${name}`}
            compact={reaction !== null && POPOVER_ACTIONS.has(reaction.input.action)}
          />
          {short === null ? null : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="self-start"
              onClick={() => {
                setFixPreset({ direction: 'Deposit', amount: short });
                setMoveOpen('Deposit');
              }}
            >
              Deposit {short} DGS
            </Button>
          )}
          {cardReactions.map((cardReaction) => (
            <div key={cardReaction.press} data-testid={`row-card-${name}`} className="flex flex-col gap-0.5">
              <span className="font-mono text-xs text-muted-foreground">{cardReaction.input.action} (card)</span>
              <ReactionLines reaction={cardReaction.reaction} testId={`row-card-result-${name}`} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
