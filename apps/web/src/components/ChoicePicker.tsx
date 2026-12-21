import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import type { Choice } from '@/chain/types';
import { Hint } from '@/components/Hint';
import { RadioGroup } from '@/components/ui/radio-group';
import { RANK_NAMES } from '@/game/cards';
import { hintOf } from '@/game/hints';
import { cn } from '@/lib/utils';

interface ChoicePickerProps {
  /** The rank of the two equal gates. */
  readonly gateRank: number;
  readonly choice: Choice;
  /** The deadline lock: the choice is disabled. */
  readonly locked: boolean;
  readonly onChoice: (choice: Choice) => void;
}

const LAST_RANK = RANK_NAMES.length - 1;

const rankRange = (from: number, to: number): string =>
  from > to ? 'no rank' : `${RANK_NAMES[from]} to ${RANK_NAMES[to]}`;

const isChoice = (value: string): value is Choice => value === 'high' || value === 'low';

/**
 * The High or Low choice of the on-turn card for equal gate ranks (demo.md *On-turn card*). The
 * choice always has a value, so Shoot never waits for it.
 */
export const ChoicePicker = ({ gateRank, choice, locked, onChoice }: ChoicePickerProps): React.JSX.Element => {
  const sides = [
    { value: 'high', label: 'High', ranks: rankRange(gateRank + 1, LAST_RANK) },
    { value: 'low', label: 'Low', ranks: rankRange(0, gateRank - 1) },
  ] as const;

  return (
    <RadioGroup
      aria-label="High or Low"
      value={choice}
      onValueChange={(value) => {
        if (!locked && isChoice(value)) {
          onChoice(value);
        }
      }}
      className={cn('grid grid-cols-2 gap-0 overflow-hidden rounded-lg border border-input bg-secondary', locked && 'opacity-50')}
    >
      {sides.map(({ value, label, ranks }) => (
        <Hint key={value} text={locked ? hintOf('deadlineLock') : null} className="border-r border-input last:border-r-0">
          <RadioGroupPrimitive.Item
            value={value}
            aria-label={label}
            aria-disabled={locked ? true : undefined}
            className={cn(
              'flex h-10 flex-auto flex-col items-center justify-center gap-0.5 leading-none',
              'not-aria-disabled:hover:bg-[#202024] aria-disabled:cursor-not-allowed aria-disabled:text-[var(--dim)]',
              'data-[state=checked]:bg-[var(--acc-soft)] data-[state=checked]:text-[var(--acc)]',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acc)]',
            )}
          >
            <span className="text-sm font-bold">{label}</span>
            <span className="text-[11px] opacity-85">{ranks}</span>
          </RadioGroupPrimitive.Item>
        </Hint>
      ))}
    </RadioGroup>
  );
};
