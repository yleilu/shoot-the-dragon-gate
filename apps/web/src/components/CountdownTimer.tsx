import type { Countdown } from '@/game/countdown';
import { countdownText } from '@/game/countdown';
import { cn } from '@/lib/utils';

interface CountdownTimerProps {
  readonly countdown: Countdown;
  readonly testId?: string;
  readonly className?: string;
}

/**
 * The value of a turn countdown, "<s> s left" (demo.md *Next step line*, **Turn countdown**). It has
 * `role="timer"`, so a screen reader does not read each change. A stale value has the muted color.
 */
export const CountdownTimer = ({ countdown, testId, className }: CountdownTimerProps): React.JSX.Element => (
  <span role="timer" data-testid={testId} className={cn('font-mono', countdown.stale && 'text-muted-foreground', className)}>
    {countdownText(countdown)}
  </span>
);
