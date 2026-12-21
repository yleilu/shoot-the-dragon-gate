import { Hint } from '@/components/Hint';
import { Slider } from '@/components/ui/slider';
import { quickSteps } from '@/game/bet';
import type { QuickStep } from '@/game/bet';
import { formatDgs } from '@/game/format';
import { hintOf } from '@/game/hints';
import { cn } from '@/lib/utils';

interface BetControlsProps {
  readonly blind: bigint;
  readonly pot: bigint;
  readonly max: bigint;
  readonly bet: bigint;
  /** The deadline lock: each control is disabled (`aria-disabled`, in the tab order, with no effect). */
  readonly locked: boolean;
  readonly onBet: (bet: bigint) => void;
}

const STEP_HINTS = {
  Min: 'one blind',
  '25%': 'a quarter of the pot',
  '50%': 'half of the pot',
  '75%': 'three quarters of the pot',
  Max: 'the max bet',
} as const;

const segmentClass = 'flex flex-col items-center justify-center gap-1 leading-none aria-disabled:cursor-not-allowed aria-disabled:text-[var(--dim)]';

// The deadline lock disables each bet control. A quick step above the max bet is also disabled
// without the lock (demo.md *Disabled controls*). The lock is the reason that ends first.
const stepHint = ({ label, amount, disabled }: QuickStep, max: bigint, locked: boolean): string | null => {
  if (locked) {
    return hintOf('deadlineLock');
  }

  return disabled ? hintOf('quickStep', { step: label, amount: formatDgs(amount), maxBet: formatDgs(max) }) : null;
};

/**
 * The bet controls of the on-turn card (demo.md *On-turn card*, *Bet amount*): the quick strip,
 * the buttons − and +, and the slider from Min to Max. A quick step above the max bet is
 * disabled. − stops at 0, and + has no upper stop, so the table checks each bet. Each disabled
 * control shows its hint.
 */
export const BetControls = ({ blind, pot, max, bet, locked, onBet }: BetControlsProps): React.JSX.Element => {
  const steps = quickSteps(pot, blind, max);
  const sliderMax = max > blind ? max : blind;
  const lower = bet > blind ? bet - blind : 0n;
  const lockHint = locked ? hintOf('deadlineLock') : null;

  return (
    <div className={cn('flex flex-col gap-3.5', locked && 'opacity-50')}>
      <div className="grid grid-cols-5 overflow-hidden rounded-lg border border-input bg-secondary">
        {steps.map((step) => {
          const { label, amount, disabled } = step;
          const selected = amount === bet && !disabled;

          return (
            <Hint key={label} text={stepHint(step, max, locked)} className="border-r border-input last:border-r-0">
              <button
                type="button"
                title={disabled || locked ? undefined : STEP_HINTS[label]}
                aria-disabled={disabled || locked ? true : undefined}
                onClick={disabled || locked ? undefined : () => onBet(amount)}
                className={cn(
                  segmentClass,
                  'h-12 flex-auto not-aria-disabled:hover:bg-[#202024]',
                  selected && 'bg-[var(--acc-soft)] text-[var(--acc)] not-aria-disabled:hover:bg-[var(--acc-soft)]',
                )}
              >
                <span className="text-sm font-bold">{label}</span>
                <span className="font-mono text-[11px] opacity-85">{formatDgs(amount)}</span>
              </button>
            </Hint>
          );
        })}
      </div>
      <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] overflow-hidden rounded-lg border border-input">
        <Hint text={lockHint} className="border-r border-input">
          <button
            type="button"
            title={locked ? undefined : 'one blind less'}
            aria-disabled={locked ? true : undefined}
            onClick={locked ? undefined : () => onBet(lower)}
            className={cn(segmentClass, 'h-12 flex-auto text-lg not-aria-disabled:hover:bg-[#202024]')}
          >
            −
          </button>
        </Hint>
        <div className="flex flex-col items-center justify-center gap-1 bg-secondary">
          <span data-testid="bet-amount" className="font-mono text-[22px] leading-none font-semibold">
            {formatDgs(bet)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            bet · <span className="font-mono">{formatDgs(blind)}</span> to{' '}
            <span className="font-mono">{formatDgs(max)}</span>
          </span>
        </div>
        <Hint text={lockHint} className="border-l border-input">
          <button
            type="button"
            title={locked ? undefined : 'one blind more'}
            aria-disabled={locked ? true : undefined}
            onClick={locked ? undefined : () => onBet(bet + blind)}
            className={cn(segmentClass, 'h-12 flex-auto text-lg not-aria-disabled:hover:bg-[#202024]')}
          >
            +
          </button>
        </Hint>
      </div>
      <Hint text={lockHint} className="flex">
        <Slider
          aria-label="Bet amount"
          min={Number(blind)}
          max={Number(sliderMax)}
          step={1}
          value={[Number(bet)]}
          aria-disabled={locked ? true : undefined}
          onValueChange={([value]) => {
            if (!locked && value !== undefined) {
              onBet(BigInt(value));
            }
          }}
          className="h-[22px]"
        />
      </Hint>
    </div>
  );
};
