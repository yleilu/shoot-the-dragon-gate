import { Hint } from '@/components/Hint';
import { StaleValue } from '@/components/StaleValue';

interface PendingMarkProps {
  /** The hint of the mark: the predicted messages (demo.md *Predictions*, **Pending mark**). */
  readonly hint: string;
  /** True while the table channel is offline, so the mark has the muted color. */
  readonly stale: boolean;
  readonly testId: string;
}

/**
 * The pending mark, the status tag "pending" on a value that comes from the predicted copy (demo.md
 * *Predictions*, **Pending mark**). It has the neutral color and a dashed outline, and no orange and no ⚠.
 */
export const PendingMark = ({ hint, stale, testId }: PendingMarkProps): React.JSX.Element => (
  <Hint text={hint}>
    <StaleValue stale={stale}>
      <span data-testid={testId} className="rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground">
        pending
      </span>
    </StaleValue>
  </Hint>
);
