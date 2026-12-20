import type { TestControls } from '@/chain/types';
import { Button } from '@/components/ui/button';

// The amounts of the chain time control (demo.md *Test controls*). One day moves the chain time to
// the expiry time of an open (misuse case 42).
const STEPS = [
  { seconds: 10, label: '+10 s' },
  { seconds: 60, label: '+60 s' },
  { seconds: 86400, label: '+1 d' },
] as const;

interface ChainTimeControlProps {
  readonly testControls: TestControls;
}

/**
 * The chain time control (demo.md *Chain time*): each button adds its amount to the time offset and
 * runs a tick at once. It sends no message. It is enabled on each table page.
 */
export const ChainTimeControl = ({ testControls }: ChainTimeControlProps): React.JSX.Element => (
  <div role="group" aria-label="Chain time" className="flex gap-1">
    {STEPS.map(({ seconds, label }) => (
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
        {label}
      </Button>
    ))}
  </div>
);
