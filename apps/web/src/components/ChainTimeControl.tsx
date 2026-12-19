import type { TestControls } from '@/chain/types';
import { Button } from '@/components/ui/button';

// The amounts of the chain time control (demo.md *Test controls*).
const STEPS_S = [10, 60] as const;

interface ChainTimeControlProps {
  readonly testControls: TestControls;
}

/**
 * The chain time control (demo.md *Chain time*): each button adds its amount to the time offset and
 * runs a tick at once. It sends no message. It is enabled on each table page.
 */
export const ChainTimeControl = ({ testControls }: ChainTimeControlProps): React.JSX.Element => (
  <div role="group" aria-label="Chain time" className="flex gap-1">
    {STEPS_S.map((seconds) => (
      <Button
        key={seconds}
        variant="outline"
        size="sm"
        className="font-mono"
        onClick={() => {
          testControls.moveChainTime(seconds).catch((error: unknown) => {
            console.error('The chain time control failed: %o', error);
          });
        }}
      >
        +{seconds} s
      </Button>
    ))}
  </div>
);
