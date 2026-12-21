import { useRef, useState } from 'react';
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
 * Holds one control and shows its hint while the pointer is on the control or the control has the
 * keyboard focus, also while the control is disabled (demo.md *Disabled controls*). A disabled
 * control is marked with `aria-disabled`, stays in the tab order and gets no pointer events, so the
 * pointer reaches this holder. The hint shows below the control, above each other layer. The holder
 * also keeps the current hint in `data-hint`, empty while the control is enabled.
 */
export const Hint = ({ text, children, className }: HintProps): React.JSX.Element => {
  const [place, setPlace] = useState<Place | null>(null);
  // The hint shows while the pointer is on the holder or the focus is in it.
  const on = useRef({ pointer: false, focus: false });
  const show = (event: React.SyntheticEvent<HTMLSpanElement>): void => {
    const { bottom, left } = event.currentTarget.getBoundingClientRect();
    setPlace({ top: bottom + GAP, left });
  };
  const leave = (cause: 'pointer' | 'focus'): void => {
    on.current[cause] = false;
    if (!on.current.pointer && !on.current.focus) {
      setPlace(null);
    }
  };

  return (
    <span
      data-hint={text ?? ''}
      onPointerEnter={(event) => {
        on.current.pointer = true;
        show(event);
      }}
      onPointerLeave={() => leave('pointer')}
      onFocus={(event) => {
        on.current.focus = true;
        show(event);
      }}
      onBlur={() => leave('focus')}
      className={cn('inline-flex [&_:disabled]:pointer-events-none [&_[data-disabled]]:pointer-events-none [&_[aria-disabled=true]]:pointer-events-none', className)}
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
