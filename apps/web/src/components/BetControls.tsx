import { Slider } from '@/components/ui/slider';
import { quickSteps } from '@/game/bet';
import { formatDgs } from '@/game/format';
import { cn } from '@/lib/utils';

interface BetControlsProps {
  readonly blind: bigint;
  readonly pot: bigint;
  readonly max: bigint;
  readonly bet: bigint;
  /** The deadline lock: each control is disabled. */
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

const segmentClass = 'flex flex-col items-center justify-center gap-1 leading-none disabled:cursor-not-allowed disabled:text-[var(--dim)]';

/**
 * The bet controls of the on-turn card (demo.md *On-turn card*, *Bet amount*): the quick strip,
 * the buttons − and +, and the slider from Min to Max. A quick step above the max bet is
 * disabled. − stops at 0, and + has no upper stop (plan ruling 13), so the table checks each bet.
 */
export const BetControls = ({ blind, pot, max, bet, locked, onBet }: BetControlsProps): React.JSX.Element => {
  const steps = quickSteps(pot, blind, max);
  const sliderMax = max > blind ? max : blind;
  const lower = bet > blind ? bet - blind : 0n;

  return (
    <div className={cn('flex flex-col gap-3.5', locked && 'opacity-50')}>
      <div className="grid grid-cols-5 overflow-hidden rounded-lg border border-input bg-secondary">
        {steps.map(({ label, amount, disabled }) => {
          const selected = amount === bet && !disabled;

          return (
            <button
              key={label}
              type="button"
              title={STEP_HINTS[label]}
              disabled={disabled || locked}
              onClick={() => onBet(amount)}
              className={cn(
                segmentClass,
                'h-12 border-r border-input last:border-r-0 hover:enabled:bg-[#202024]',
                selected && 'bg-[var(--acc-soft)] text-[var(--acc)] hover:enabled:bg-[var(--acc-soft)]',
              )}
            >
              <span className="text-sm font-bold">{label}</span>
              <span className="font-mono text-[11px] opacity-85">{formatDgs(amount)}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] overflow-hidden rounded-lg border border-input">
        <button
          type="button"
          title="one blind less"
          disabled={locked}
          onClick={() => onBet(lower)}
          className={cn(segmentClass, 'h-12 border-r border-input text-lg hover:enabled:bg-[#202024]')}
        >
          −
        </button>
        <div className="flex flex-col items-center justify-center gap-1 bg-secondary">
          <span data-testid="bet-amount" className="font-mono text-[22px] leading-none font-semibold">
            {formatDgs(bet)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            bet · <span className="font-mono">{formatDgs(blind)}</span> to{' '}
            <span className="font-mono">{formatDgs(max)}</span>
          </span>
        </div>
        <button
          type="button"
          title="one blind more"
          disabled={locked}
          onClick={() => onBet(bet + blind)}
          className={cn(segmentClass, 'h-12 border-l border-input text-lg hover:enabled:bg-[#202024]')}
        >
          +
        </button>
      </div>
      <Slider
        aria-label="Bet amount"
        min={Number(blind)}
        max={Number(sliderMax)}
        step={1}
        value={[Number(bet)]}
        disabled={locked}
        onValueChange={([value]) => {
          if (value !== undefined) {
            onBet(BigInt(value));
          }
        }}
        className="h-[22px]"
      />
    </div>
  );
};
