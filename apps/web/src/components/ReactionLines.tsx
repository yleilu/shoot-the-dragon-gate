import type { Reaction } from '@/game/reactions';
import { cn } from '@/lib/utils';

interface ReactionLinesProps {
  readonly reaction: Reaction | null;
  /** The `data-testid` of the first line. The why line and the fix line add `-why` and `-fix`. */
  readonly testId: string;
  /** Shows only the code and its name of a refusal, for example in the row of a popover action. */
  readonly compact?: boolean;
  /** Text before the mark ⚠ of a refusal, on the same line, for example `TableOpenRefused ·`. */
  readonly lead?: string;
  readonly className?: string;
}

/**
 * The reaction next to a control (demo.md *Reactions*): "sending", "ok", or for a refusal the code
 * and its name after the mark ⚠, the why line and the fix line.
 */
export const ReactionLines = ({ reaction, testId, compact = false, lead, className }: ReactionLinesProps): React.JSX.Element => {
  if (reaction === null || reaction.kind !== 'refused') {
    const text = reaction === null ? '' : reaction.kind === 'sending' ? 'sending' : (reaction.text ?? 'ok');

    return (
      <span className={cn('font-mono text-xs', className)}>
        <span data-testid={testId}>{text}</span>
      </span>
    );
  }

  return (
    <span className={cn('flex flex-col gap-0.5 text-xs', className)}>
      <span className="font-mono whitespace-nowrap">
        {lead === undefined ? null : <span className="font-bold">{lead} </span>}
        <span aria-hidden="true">⚠ </span>
        <span data-testid={testId}>{reaction.head}</span>
      </span>
      {compact ? null : (
        <>
          <span data-testid={`${testId}-why`}>{reaction.why}</span>
          <span data-testid={`${testId}-fix`} className="text-muted-foreground">
            {reaction.fix}
          </span>
        </>
      )}
    </span>
  );
};
