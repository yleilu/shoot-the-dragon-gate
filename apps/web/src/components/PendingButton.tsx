import { Hint } from '@/components/Hint';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { hintOf } from '@/game/hints';

type PendingButtonProps = React.ComponentProps<typeof Button> & {
  /** True from the press to the result of the action of the button (demo.md *Reactions*, **Pending actions**). */
  readonly pending: boolean;
  /** The hint of the disabled button for another cause, or `null` (demo.md *Disabled controls*). It wins over the hint `pending`. */
  readonly hint?: string | null;
  /** The class of the holder of the hint. */
  readonly hintClassName?: string;
};

/**
 * A button that shows a spinner while its action is pending. While `pending` is true, the button is
 * marked with `aria-disabled` and ignores its press, and its hint is the hint `pending`, unless `hint`
 * gives another hint.
 */
export const PendingButton = ({ pending, hint = null, hintClassName, disabled, children, ...props }: PendingButtonProps): React.JSX.Element => (
  <Hint text={hint ?? (pending ? hintOf('pending') : null)} className={hintClassName}>
    <Button {...props} aria-disabled={pending || hint !== null || disabled === true ? true : undefined} aria-busy={pending}>
      {/* The button keeps its label, so the spinner is not a part of its name. */}
      {pending ? <Spinner aria-hidden="true" role={undefined} aria-label={undefined} /> : null}
      {children}
    </Button>
  </Hint>
);
