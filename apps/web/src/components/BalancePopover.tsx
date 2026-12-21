import { useAtomValue } from 'jotai';
import { useId, useState } from 'react';
import { Hint } from '@/components/Hint';
import { PendingButton } from '@/components/PendingButton';
import { ReactionLines } from '@/components/ReactionLines';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { checkAmountText } from '@/game/amount-text';
import { formatDgsOrDash } from '@/game/format';
import { amountReaction } from '@/game/reactions';
import type { Reaction } from '@/game/reactions';
import { snapshotAtom } from '@/state/atoms';

interface BalancePopoverProps {
  /** The `data-testid` of the trigger. */
  readonly testId: string;
  /** The name of the balance on the trigger, for example "wallet". */
  readonly label: string;
  /** `null` while the console did not read the balance yet: the trigger shows a dash. */
  readonly balance: bigint | null;
  /** The action of the popover: "Deposit" or "Withdraw". */
  readonly action: 'Deposit' | 'Withdraw';
  /** The reaction to the last action of the popover, or `null` when the last action of the row was another one. */
  readonly reaction: Reaction | null;
  /** The hint of the disabled trigger, or `null` while the popover is enabled (demo.md *Disabled controls*). */
  readonly hint: string | null;
  /** True while the action of the popover waits for its result (demo.md *Reactions*, **Pending actions**). */
  readonly pending: boolean;
  readonly onSend: (amount: bigint) => void;
  /** Records a console refusal of the amount text. The popover sends nothing for it. */
  readonly onRefuse: (reaction: Reaction) => void;
}

// demo.md *Reaction layout*: the amount has a fixed width, so the popovers of all player rows line
// up in columns. The width holds 4 digits, the point and 9 decimals. A longer amount shortens, and
// the hint of the trigger shows the full amount.
const AMOUNT_SLOT = 'inline-block w-[14ch] truncate text-right tabular-nums';

/**
 * A balance of a player row with a popover that sends one action with a DGS amount. A text that no
 * message can carry gets a console refusal and sends nothing (demo.md *Console refusals*, kind 1).
 * The table checks each other amount. The reaction shows below the amount field.
 */
export const BalancePopover = ({ testId, label, balance, action, reaction, hint, pending, onSend, onRefuse }: BalancePopoverProps): React.JSX.Element => {
  const inputId = useId();
  const { mode } = useAtomValue(snapshotAtom);
  const amount = formatDgsOrDash(balance);
  const [text, setText] = useState('');
  const send = (): void => {
    const checked = checkAmountText(text, { zeroCheck: true });
    if (checked.ok) {
      onSend(checked.amount);
    } else {
      onRefuse(amountReaction(checked, action, mode));
    }
  };

  return (
    <Popover>
      <Hint text={hint}>
        <PopoverTrigger asChild>
          <Button
            data-testid={testId}
            variant="ghost"
            size="sm"
            aria-disabled={hint !== null ? true : undefined}
            className="font-mono text-[13px] font-normal"
            title={amount}
          >
            <span className="text-muted-foreground">{label}</span>{' '}
            <span className={AMOUNT_SLOT}>{amount}</span>
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2.5 rounded-lg">
        <label htmlFor={inputId} className="text-[13px] text-muted-foreground">
          {action} amount (DGS)
        </label>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <Input
            id={inputId}
            value={text}
            inputMode="decimal"
            className="h-8 font-mono"
            onChange={(event) => setText(event.target.value)}
          />
          <PendingButton type="submit" size="sm" pending={pending}>
            {action}
          </PendingButton>
        </form>
        <ReactionLines reaction={reaction} testId="popover-result" />
      </PopoverContent>
    </Popover>
  );
};
