import { RANK_NAMES, cardLabel, rankOf, suitOf } from '@/game/cards';

// Hearts and diamonds are red. Spades and clubs are black.
const RED_SUITS = new Set([1, 2]);

interface CardFaceProps {
  /** The `data-testid` of the card: `gate-1`, `gate-2` or `hit-card`. */
  readonly testId: string;
  /** The card value 0 to 51, or `null` for an empty slot. */
  readonly value: number | null;
  /** The text of the empty slot. */
  readonly emptyLabel: string;
}

/** One playing card of the round area, or the empty slot of a card. */
export const CardFace = ({ testId, value, emptyLabel }: CardFaceProps): React.JSX.Element => {
  if (value === null) {
    return (
      <div
        data-testid={testId}
        data-value=""
        className="flex h-[118px] w-[84px] items-center justify-center rounded-md border-2 border-dashed border-input text-center text-xs text-[var(--dim)]"
      >
        {emptyLabel}
      </div>
    );
  }
  const rank = RANK_NAMES[rankOf(value)];
  const label = cardLabel(value);
  const ink = RED_SUITS.has(suitOf(value)) ? 'text-[#b91c1c]' : 'text-[#18181b]';

  return (
    <div
      data-testid={testId}
      data-value={String(value)}
      aria-label={label}
      className={`flex h-[118px] w-[84px] flex-col justify-between rounded-md bg-[#ededf0] px-2 py-1.5 ${ink}`}
    >
      <b className="text-xl leading-none">{rank}</b>
      <span aria-hidden="true" className="text-center text-[34px] leading-none">
        {label.slice(rank.length)}
      </span>
      <span />
    </div>
  );
};
