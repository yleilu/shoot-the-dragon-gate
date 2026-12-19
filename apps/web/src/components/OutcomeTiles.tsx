import type { Choice } from '@/chain/types';
import { rankOf, RANK_NAMES } from '@/game/cards';
import { tileChances } from '@/game/chance';
import type { TileKind } from '@/game/chance';
import { formatDgs } from '@/game/format';

interface OutcomeTilesProps {
  readonly gate1: number;
  readonly gate2: number;
  readonly shoeCopy: readonly number[];
  readonly bet: bigint;
  readonly choice: Choice;
}

// The money change of each tile in bets (gameplay/round.md *Result when the gate ranks differ*
// and *Result when the gate ranks are equal*). Above and below follow the High or Low choice.
const betsOf = (tile: TileKind, choice: Choice): bigint => {
  switch (tile) {
    case 'between':
      return 1n;
    case 'outside':
      return -1n;
    case 'post':
      return -2n;
    case 'above':
      return choice === 'high' ? 1n : -1n;
    case 'below':
      return choice === 'low' ? 1n : -1n;
    case 'same':
      return -3n;
  }
};

// The tile text uses the minus sign U+2212 (plan *UI contract*).
const tileMoney = (amount: bigint): string => {
  if (amount > 0n) {
    return `+${formatDgs(amount)}`;
  }

  return amount < 0n ? `\u2212${formatDgs(-amount)}` : formatDgs(0n);
};

const chanceText = (cards: number, total: number): string =>
  `${cards}/${total} · ${total === 0 ? 0 : Math.round((cards * 100) / total)}%`;

const whenText = (tile: TileKind, low: number, high: number): string => {
  switch (tile) {
    case 'between':
      return 'between the gates';
    case 'outside':
      return 'outside the gates';
    case 'post':
      return `post ${RANK_NAMES[low]} or ${RANK_NAMES[high]}`;
    case 'above':
      return `above ${RANK_NAMES[low]}`;
    case 'below':
      return `below ${RANK_NAMES[low]}`;
    case 'same':
      return `another ${RANK_NAMES[low]}`;
  }
};

/**
 * The outcome tiles of the on-turn card (demo.md *On-turn card*): one tile for each outcome of
 * the hit card, with the money change for the bet and the chance from the shoe copy.
 */
export const OutcomeTiles = ({ gate1, gate2, shoeCopy, bet, choice }: OutcomeTilesProps): React.JSX.Element => {
  const ranks = [rankOf(gate1), rankOf(gate2)];
  const low = Math.min(...ranks);
  const high = Math.max(...ranks);

  return (
    <div className="grid grid-cols-3 overflow-hidden rounded-lg border">
      {tileChances(rankOf(gate1), rankOf(gate2), shoeCopy).map(({ tile, cards, total }) => (
        <div
          key={tile}
          data-testid={`tile-${tile}`}
          className="flex flex-col gap-0.5 border-r px-2 py-2.5 text-center last:border-r-0"
        >
          <span className="font-mono text-[15px] font-semibold">{tileMoney(betsOf(tile, choice) * bet)}</span>
          <span className="text-[11px] text-muted-foreground">{whenText(tile, low, high)}</span>
          <span className="font-mono text-[11px] text-[var(--dim)]">{chanceText(cards, total)}</span>
        </div>
      ))}
    </div>
  );
};
