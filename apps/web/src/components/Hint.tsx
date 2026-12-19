import { useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface HintProps {
  /** The hint of the disabled control, or `null` while the control is enabled. */
  readonly text: string | null;
  readonly children: React.ReactNode;
  readonly className?: string;
}

interface Place {
  readonly top: number;
  readonly left: number;
}

// The gap between the control and its hint, in px.
const GAP = 6;

/**
 * Holds one control and shows its hint while the pointer is on the control, also while the control
 * is disabled (demo.md *Disabled controls*). A disabled control gets no pointer events, so the
 * pointer reaches this holder. The hint shows below the control, above each other layer. The holder
 * also keeps the current hint in `data-hint`, empty while the control is enabled.
 */
export const Hint = ({ text, children, className }: HintProps): React.JSX.Element => {
  const [place, setPlace] = useState<Place | null>(null);
  const show = (event: React.SyntheticEvent<HTMLSpanElement>): void => {
    const { bottom, left } = event.currentTarget.getBoundingClientRect();
    setPlace({ top: bottom + GAP, left });
  };
  const hide = (): void => setPlace(null);
  // A control that becomes disabled loses the focus. The hint stays while the pointer is still on it.
  const blur = (event: React.FocusEvent<HTMLSpanElement>): void => {
    if (!event.currentTarget.matches(':hover')) {
      hide();
    }
  };

  return (
    <span
      data-hint={text ?? ''}
      onPointerEnter={show}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={blur}
      className={cn('inline-flex [&_:disabled]:pointer-events-none [&_[data-disabled]]:pointer-events-none', className)}
    >
      {children}
      {text === null || place === null
        ? null
        : createPortal(
            <span
              role="tooltip"
              style={{ top: place.top, left: place.left }}
              className="fixed z-50 max-w-80 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
            >
              {text}
            </span>,
            document.body,
          )}
    </span>
  );
};
