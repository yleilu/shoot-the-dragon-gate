import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDgs, parseDgs } from '@/game/format';

interface BalancePopoverProps {
  /** The `data-testid` of the trigger. */
  readonly testId: string;
  /** The name of the balance on the trigger, for example "wallet". */
  readonly label: string;
  readonly balance: bigint;
  /** The action of the popover: "Deposit" or "Withdraw". */
  readonly action: string;
  readonly onSend: (amount: bigint) => void;
}

/**
 * A balance of a player row with a popover that sends one action with a DGS amount. A text that
 * is not a DGS amount shows a warning and sends nothing. The table checks each other amount.
 */
export const BalancePopover = ({ testId, label, balance, action, onSend }: BalancePopoverProps): React.JSX.Element => {
  const inputId = useId();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const send = (): void => {
    const amount = parseDgs(text.trim());
    setInvalid(amount === null);
    if (amount !== null) {
      onSend(amount);
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button data-testid={testId} variant="ghost" size="sm" className="font-mono text-[13px] font-normal">
          <span className="text-muted-foreground">{label}</span> {formatDgs(balance)}
        </Button>
      </PopoverTrigger>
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
          <Button type="submit" size="sm">
            {action}
          </Button>
        </form>
        {invalid ? <span className="text-xs">⚠ not a DGS amount</span> : null}
      </PopoverContent>
    </Popover>
  );
};
