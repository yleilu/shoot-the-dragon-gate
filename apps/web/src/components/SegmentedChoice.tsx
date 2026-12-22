import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { Hint } from '@/components/Hint';
import { RadioGroup } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';

/**
 * The muted look of a control that stays enabled and shows a hint: muted text and a dashed outline
 * (demo.md *Move DGS popover*, **Withdraw of a seated player**).
 */
export const MUTED_DASHED =
  'text-muted-foreground outline-1 -outline-offset-2 outline-dashed outline-muted-foreground/60 focus-visible:outline-solid';

export interface SegmentedOption {
  readonly value: string;
  readonly label: string;
  /** The small line under the label. */
  readonly detail?: string;
  /** The hint of the option, or `null`. */
  readonly hint?: string | null;
  /** Muted text and a dashed outline. The selected fill stays. */
  readonly muted?: boolean;
  /** True while the option is disabled: it is marked with `aria-disabled`, shows its hint and a press does not select it. */
  readonly disabled?: boolean;
}

interface SegmentedChoiceProps {
  /** The accessible name of the group. */
  readonly label: string;
  readonly value: string;
  readonly options: readonly SegmentedOption[];
  /** True while the choice is disabled: each option is marked with `aria-disabled` and a press changes nothing. */
  readonly locked: boolean;
  readonly onValue: (value: string) => void;
}

/**
 * The one segmented style of the console: a radio group of flush cells with the orange selected
 * state (demo.md *Move DGS popover*, part 1). The High or Low choice and the direction toggle use it.
 */
export const SegmentedChoice = ({ label, value, options, locked, onValue }: SegmentedChoiceProps): React.JSX.Element => (
  <RadioGroup
    aria-label={label}
    value={value}
    onValueChange={(next) => {
      if (!locked && options.find((option) => option.value === next)?.disabled !== true) {
        onValue(next);
      }
    }}
    className={cn('grid grid-cols-2 gap-0 overflow-hidden rounded-lg border border-input bg-secondary', locked && 'opacity-50')}
  >
    {options.map((option) => (
      <Hint key={option.value} text={option.hint ?? null} className="border-r border-input last:border-r-0">
        <RadioGroupPrimitive.Item
          value={option.value}
          aria-label={option.label}
          aria-disabled={locked || option.disabled === true ? true : undefined}
          className={cn(
            'flex h-10 flex-auto flex-col items-center justify-center gap-0.5 leading-none',
            'not-aria-disabled:hover:bg-[#202024] aria-disabled:cursor-not-allowed aria-disabled:text-[var(--dim)]',
            'data-[state=checked]:bg-[var(--acc-soft)] data-[state=checked]:text-[var(--acc)]',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acc)]',
            option.muted === true && cn(MUTED_DASHED, 'data-[state=checked]:text-muted-foreground'),
          )}
        >
          <span className="text-sm font-bold">{option.label}</span>
          {option.detail === undefined ? null : <span className="text-[11px] opacity-85">{option.detail}</span>}
        </RadioGroupPrimitive.Item>
      </Hint>
    ))}
  </RadioGroup>
);
