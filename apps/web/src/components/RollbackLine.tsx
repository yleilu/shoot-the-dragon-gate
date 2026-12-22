import type { RollbackView } from '@/chain/types';
import { Button } from '@/components/ui/button';
import { rollbackLineText } from '@/game/prediction';

interface RollbackLineProps {
  readonly rollback: RollbackView;
  /** The player names by raw address. */
  readonly names: ReadonlyMap<string, string>;
  /** The state Timeout failing of the table, for the reason text of `timeoutFailing`. */
  readonly timeoutFailing: { readonly exitCode: number } | null;
  readonly onDismiss: () => void;
}

/**
 * The rollback line of the round area, directly below the Next step line (demo.md *Predictions*, **Rollback line**).
 * It has the neutral color and one button, "Dismiss".
 */
export const RollbackLine = ({ rollback, names, timeoutFailing, onDismiss }: RollbackLineProps): React.JSX.Element => (
  <div data-testid="rollback-line" aria-live="polite" className="flex items-center gap-2.5 rounded-md border border-dashed px-3 py-2.5">
    <span className="text-[13px] text-foreground">{rollbackLineText(rollback, names, timeoutFailing)}</span>
    <Button type="button" variant="outline" size="xs" className="ml-auto" onClick={onDismiss}>
      Dismiss
    </Button>
  </div>
);
