import { useState } from 'react';
import type { PlayerView, ReadyTableView, SeatView, TableView } from '@/chain/types';
import { StaleValue } from '@/components/StaleValue';
import { formatDgs, formatDgsOrDash } from '@/game/format';
import { cn } from '@/lib/utils';

// The pill of the mockup: a 264 × 150 box, a straight part of 2 × 66 px and a radius of 46 px.
const WIDTH = 264;
const HEIGHT = 150;
const CENTER_X = 132;
const CENTER_Y = 71;
const HALF_STRAIGHT = 66;
const RADIUS = 46;
const AVATAR_HALF = 17;
const PERIMETER = 4 * HALF_STRAIGHT + 2 * Math.PI * RADIUS;

/** The point at `distance` along the pill, clockwise from the top center. */
const pointAt = (distance: number): readonly [number, number] => {
  const topRight = HALF_STRAIGHT;
  const rightArc = topRight + Math.PI * RADIUS;
  const bottom = rightArc + 2 * HALF_STRAIGHT;
  const leftArc = bottom + Math.PI * RADIUS;
  if (distance < topRight) {
    return [CENTER_X + distance, CENTER_Y - RADIUS];
  }
  if (distance < rightArc) {
    const angle = -Math.PI / 2 + (distance - topRight) / RADIUS;

    return [CENTER_X + HALF_STRAIGHT + RADIUS * Math.cos(angle), CENTER_Y + RADIUS * Math.sin(angle)];
  }
  if (distance < bottom) {
    return [CENTER_X + HALF_STRAIGHT - (distance - rightArc), CENTER_Y + RADIUS];
  }
  if (distance < leftArc) {
    const angle = Math.PI / 2 + (distance - bottom) / RADIUS;

    return [CENTER_X - HALF_STRAIGHT + RADIUS * Math.cos(angle), CENTER_Y + RADIUS * Math.sin(angle)];
  }

  return [CENTER_X - HALF_STRAIGHT + (distance - leftArc), CENTER_Y - RADIUS];
};

/** The seats in seat order, turned so that the player on turn is first. */
const ringOrder = (seats: readonly SeatView[], onTurn: string | null): readonly SeatView[] => {
  const start = Math.max(
    0,
    seats.findIndex((seat) => seat.player === onTurn),
  );

  return [...seats.slice(start), ...seats.slice(0, start)];
};

interface SeatDetailProps {
  readonly seat: SeatView;
  readonly place: number;
  readonly table: TableView;
  readonly player: PlayerView | undefined;
  readonly below: boolean;
  readonly tableStale: boolean;
  readonly consoleStale: boolean;
}

const SeatDetail = ({ seat, place, table, player, below, tableStale, consoleStale }: SeatDetailProps): React.JSX.Element => {
  const balance = player === undefined ? 0n : (table.balances.get(player.address) ?? 0n);

  return (
    <div
      data-testid={`ring-detail-${seat.player}`}
      role="tooltip"
      className={cn(
        'absolute left-1/2 z-10 min-w-[170px] -translate-x-1/2 rounded-md border border-input bg-[#232327] px-2.5 py-2 text-left text-xs leading-normal whitespace-nowrap',
        below ? 'top-[calc(100%+8px)]' : 'bottom-[calc(100%+8px)]',
      )}
    >
      <b>{seat.player}</b>{' '}
      <span className="text-muted-foreground">
        · {place} of {table.seats.length} in seat order
      </span>
      <br />
      <span className="font-mono">
        balance{' '}
        <StaleValue stale={tableStale}>
          <span data-testid={`ring-balance-${seat.player}`}>{formatDgs(balance)}</span>
        </StaleValue>{' '}
        · wallet{' '}
        <StaleValue stale={consoleStale && player !== undefined && player.dgs !== null}>
          <span data-testid={`ring-wallet-${seat.player}`}>{player === undefined ? '—' : formatDgsOrDash(player.dgs)}</span>
        </StaleValue>
      </span>
      <br />
      pot blind {seat.paid ? 'paid' : 'due'}
      <br />
      <span className="text-muted-foreground">Timeout count {seat.timeoutCount}</span>
    </div>
  );
};

interface SeatRingProps {
  readonly table: ReadyTableView;
  readonly players: readonly PlayerView[];
  /** True while the table channel is offline, so the balances of the table can be old. */
  readonly tableStale: boolean;
  /** True while the console channel is offline, so the wallet balances can be old. */
  readonly consoleStale: boolean;
}

/**
 * The seat ring of the round area: the seated players on a pill, the player on turn at the top,
 * the others clockwise in seat order. The detail card of a seat shows while the pointer is on the
 * seat. It uses React state and no timer, so it works with the paused clock of the browser tests.
 */
export const SeatRing = ({ table, players, tableStale, consoleStale }: SeatRingProps): React.JSX.Element => {
  const [shown, setShown] = useState<string | null>(null);
  const { seats, turn, config } = table;
  const order = ringOrder(seats, turn === null ? null : turn.player);

  return (
    <div className="relative flex-[0_0_264px] self-center" style={{ height: HEIGHT }}>
      <svg width={WIDTH} height={HEIGHT} className="absolute inset-0" aria-hidden="true">
        <rect
          x={CENTER_X - HALF_STRAIGHT - RADIUS}
          y={CENTER_Y - RADIUS}
          width={2 * (HALF_STRAIGHT + RADIUS)}
          height={2 * RADIUS}
          rx={RADIUS}
          fill="var(--sunk)"
          stroke="var(--line2)"
        />
      </svg>
      <div className="pointer-events-none absolute inset-x-0 top-[55px] flex flex-col items-center gap-0.5">
        <span className="font-mono text-[15px] font-semibold">
          {seats.length} / {config.maxSeats}
        </span>
        <span className="text-[10px] text-muted-foreground">seated · min {config.minPlayers} · turn ↻</span>
      </div>
      <div data-testid="seat-ring" aria-label="Seats in turn order" className="absolute inset-0">
        {order.map((seat, index) => {
          const [x, y] = pointAt((PERIMETER * index) / order.length);
          const onTurn = turn !== null && turn.player === seat.player;
          const below = y < CENTER_Y;
          const place = seats.indexOf(seat) + 1;

          return (
            <div
              key={seat.seatKey}
              data-testid={`ring-seat-${seat.player}`}
              tabIndex={0}
              aria-label={`${seat.player}, ${place} of ${seats.length} in seat order`}
              className="absolute outline-none"
              style={{ left: Math.round(x - AVATAR_HALF), top: Math.round(y - AVATAR_HALF) }}
              onPointerEnter={() => setShown(seat.player)}
              onPointerLeave={() => setShown(null)}
              onFocus={() => setShown(seat.player)}
              onBlur={() => setShown(null)}
            >
              <div
                className={cn(
                  'flex size-[34px] items-center justify-center rounded-md bg-[#d4d4d8] text-sm font-bold text-[#18181b]',
                  onTurn && 'shadow-[0_0_0_2px_var(--panel),0_0_0_4px_var(--acc)]',
                )}
              >
                {seat.player.slice(0, 1)}
              </div>
              <span
                className={cn(
                  'absolute top-[38px] left-1/2 -translate-x-1/2 text-[10px] whitespace-nowrap',
                  onTurn ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {seat.player}
              </span>
              {shown === seat.player ? (
                <SeatDetail
                  seat={seat}
                  place={place}
                  table={table}
                  player={players.find(({ name }) => name === seat.player)}
                  below={below}
                  tableStale={tableStale}
                  consoleStale={consoleStale}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};
