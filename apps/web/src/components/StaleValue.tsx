import type { ReactNode } from 'react';

interface StaleValueProps {
  /** True while the channel that gave the value is offline. */
  readonly stale: boolean;
  readonly children: ReactNode;
}

/**
 * A value that can be old (demo.md *Status bar*, **Old values**). While `stale` is true, the value
 * shows in the muted color, also inside its own elements, and the wrapper has `data-stale="true"`.
 * Otherwise the value shows with no wrapper.
 */
export const StaleValue = ({ stale, children }: StaleValueProps): React.JSX.Element =>
  stale ? (
    <span data-stale="true" className="text-muted-foreground [&_*]:text-muted-foreground!">
      {children}
    </span>
  ) : (
    <>{children}</>
  );
