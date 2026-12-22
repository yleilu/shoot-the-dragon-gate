import { useAtomValue } from 'jotai';
import { useId, useRef, useState } from 'react';
import { Hint } from '@/components/Hint';
import { PendingButton } from '@/components/PendingButton';
import { ReactionLines } from '@/components/ReactionLines';
import { MUTED_DASHED, SegmentedChoice } from '@/components/SegmentedChoice';
import { StaleValue } from '@/components/StaleValue';
import { WalletValue } from '@/components/WalletValue';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { checkAmountText } from '@/game/amount-text';
import { formatDgs } from '@/game/format';
import { SEATED_WITHDRAW_HINT, hintOf } from '@/game/hints';
import { amountReaction } from '@/game/reactions';
import type { Reaction } from '@/game/reactions';
import { cn } from '@/lib/utils';
import { snapshotAtom } from '@/state/atoms';

export type Direction = 'Deposit' | 'Withdraw';

const DIRECTIONS: readonly Direction[] = ['Deposit', 'Withdraw'];

const isDirection = (value: string): value is Direction => value === 'Deposit' || value === 'Withdraw';

interface MoveDgsPopoverProps {
  readonly name: string;
  /** The wallet balance, or `null` while the console did not read it yet. */
  readonly dgs: bigint | null;
  /** The player balance in the table. */
  readonly balance: bigint;
  /** The blind of the table, or `null` while the table has no config. */
  readonly blind: bigint | null;
  /** True for a seated player: the Withdraw stays enabled, with a muted look and a hint. */
  readonly seated: boolean;
  /** True while the console channel is offline: the wallet balance shows muted (demo.md *Status bar*, Old values). */
  readonly consoleStale: boolean;
  /** True while the table channel is offline: the player balance shows muted. */
  readonly tableStale: boolean;
  /** The hint of the two disabled row buttons (the table is not ready, the keys are unreadable), or `null`. */
  readonly hint: string | null;
  /** The hint of the Withdraw row button and the Withdraw option while a predicted change blocks the Withdraw, or `null` (demo.md *Predictions*, **Blocked actions**). */
  readonly withdrawBlocked: string | null;
  readonly pending: { readonly Deposit: boolean; readonly Withdraw: boolean };
  /** The reaction to the last Deposit or Withdraw of the row, or `null`. */
  readonly reaction: Reaction | null;
  /** The row button that opened the popover, or `null` while it is closed. */
  readonly open: Direction | null;
  readonly onOpenChange: (open: Direction | null) => void;
  /** A direction and an amount text that the open sets, or `null`. */
  readonly preset: { readonly direction: Direction; readonly amount: string } | null;
  readonly onSend: (direction: Direction, amount: bigint) => void;
  /** Records a console refusal of the amount text. The popover sends nothing for it. */
  readonly onRefuse: (direction: Direction, reaction: Reaction) => void;
}

type FormProps = Omit<MoveDgsPopoverProps, 'hint' | 'open' | 'onOpenChange' | 'name'> & { readonly start: Direction };

// The text of the submit button: the direction, and the amount while the field holds a number.
const submitText = (direction: Direction, text: string): string => {
  const checked = checkAmountText(text, { zeroCheck: true });

  return !checked.ok && checked.code === 'C1' ? direction : `${direction} ${text.trim()} DGS`;
};

/** The content of the popover. It mounts at each open, so each open starts with the direction of the opener and an empty field. */
const MoveForm = ({ dgs, balance, blind, seated, withdrawBlocked, consoleStale, tableStale, pending, reaction, preset, start, onSend, onRefuse }: FormProps): React.JSX.Element => {
  const inputId = useId();
  const { mode } = useAtomValue(snapshotAtom);
  const [direction, setDirection] = useState<Direction>(preset === null ? start : preset.direction);
  const [text, setText] = useState(preset === null ? '' : preset.amount);
  const busy = pending.Deposit || pending.Withdraw;
  const pendingHint = busy ? hintOf('movePending') : null;
  const shown = direction === 'Deposit' ? dgs : balance;
  const unread = shown === null;
  const mutedWithdraw = seated && direction === 'Withdraw' && !busy;
  // A quick amount that has no value is disabled with the hint of its cause (demo.md *Disabled controls*).
  const quick = (label: string, amount: bigint | null, unreadHint: string): React.JSX.Element => (
    <PendingButton
      type="button"
      variant="outline"
      size="xs"
      pending={false}
      hint={pendingHint ?? (amount === null ? unreadHint : null)}
      onClick={() => {
        if (amount !== null) {
          setText(formatDgs(amount));
        }
      }}
    >
      {label}
    </PendingButton>
  );
  // A Withdraw that waits for a predicted change sends nothing, also by the key Enter in the amount field.
  const submitHint = busy || direction !== 'Withdraw' ? null : withdrawBlocked;
  const send = (): void => {
    if (submitHint !== null) {
      return;
    }
    const checked = checkAmountText(text, { zeroCheck: true });
    if (checked.ok) {
      onSend(direction, checked.amount);
    } else {
      onRefuse(direction, amountReaction(checked, direction, mode));
    }
  };
  const submit = (
    <PendingButton type="submit" size="sm" data-testid="move-dgs-submit" pending={busy} hint={submitHint} className={cn('min-w-0 flex-auto', mutedWithdraw && cn(MUTED_DASHED, 'bg-transparent hover:bg-accent'))}>
      <span className="truncate">{busy ? 'Confirming…' : submitText(direction, text)}</span>
    </PendingButton>
  );

  return (
    <>
      <SegmentedChoice
        label="Direction"
        value={direction}
        locked={busy}
        onValue={(value) => {
          if (isDirection(value)) {
            setDirection(value);
          }
        }}
        options={[
          { value: 'Deposit', label: 'Deposit', detail: 'wallet → table', hint: pendingHint },
          {
            value: 'Withdraw',
            label: 'Withdraw',
            detail: 'table → wallet',
            hint: pendingHint ?? withdrawBlocked ?? (seated ? SEATED_WITHDRAW_HINT : null),
            muted: seated,
            disabled: withdrawBlocked !== null,
          },
        ]}
      />
      <p className="font-mono text-[13px]">
        <span className="text-muted-foreground">{direction === 'Deposit' ? 'In wallet: ' : 'In table: '}</span>
        {direction === 'Deposit' ? (
          <StaleValue stale={consoleStale && !unread}>
            <WalletValue text={unread ? '—' : formatDgs(shown)} reading={unread} stale={false} />
            {unread ? '' : ' DGS'}
          </StaleValue>
        ) : (
          <StaleValue stale={tableStale}>
            <span>{formatDgs(balance)}</span> DGS
          </StaleValue>
        )}
      </p>
      <form
        className="flex flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {direction} amount (DGS)
        </label>
        <Hint text={pendingHint} className="w-full">
          <Input
            id={inputId}
            value={text}
            inputMode="decimal"
            readOnly={busy}
            aria-disabled={busy ? true : undefined}
            className="h-8 font-mono"
            onChange={(event) => setText(event.target.value)}
          />
        </Hint>
        <div className="flex gap-1.5">
          {quick('Max', shown, hintOf('maxUnread'))}
          {quick(`1 blind (${blind === null ? '—' : formatDgs(blind)})`, blind, hintOf('notReady'))}
          {quick(`5 blinds (${blind === null ? '—' : formatDgs(5n * blind)})`, blind === null ? null : 5n * blind, hintOf('notReady'))}
        </div>
        {mutedWithdraw ? <Hint text={SEATED_WITHDRAW_HINT}>{submit}</Hint> : submit}
      </form>
      <ReactionLines reaction={reaction} testId="popover-result" />
    </>
  );
};

/**
 * The Deposit and Withdraw buttons of a player row and the one popover that they open (demo.md
 * *Page layout*, *Move DGS popover*). The table checks each amount, so the popover blocks no amount
 * above the balance line. A text that no message can carry gets a console refusal and sends nothing.
 */
export const MoveDgsPopover = ({ name, hint, open, onOpenChange, ...form }: MoveDgsPopoverProps): React.JSX.Element => {
  const anchor = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The row button that opened the popover. `open` is `null` while the close runs, so the ref keeps it.
  const opener = useRef<Direction>('Deposit');
  const { withdrawBlocked } = form;
  // True after a press outside the popover and its row buttons: the clicked element keeps the focus (as Radix does for a non-modal popover).
  const outside = useRef(false);
  if (open !== null) {
    opener.current = open;
  }

  return (
    <Popover open={open !== null} onOpenChange={(next) => (next ? undefined : onOpenChange(null))}>
      <PopoverAnchor ref={anchor} className="inline-flex">
        <Hint text={hint}>
          {/* The children of the group are hint holders, so the focus lift of the group moves to the holder with the focus. */}
          <ButtonGroup aria-label="Move DGS" className="[&>*]:focus-within:relative [&>*]:focus-within:z-10">
            {DIRECTIONS.map((direction) => {
              // A Withdraw that waits for a predicted change is disabled with its own hint. The row hint wins.
              const waits = direction === 'Withdraw' && hint === null && withdrawBlocked !== null;
              const button = (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`move-${direction.toLowerCase()}-${name}`}
                  data-state={open === direction ? 'open' : 'closed'}
                  aria-haspopup="dialog"
                  aria-expanded={open === direction}
                  aria-disabled={hint === null && !waits ? undefined : true}
                  className="px-2.5 data-[state=open]:bg-input/50"
                  onClick={() => onOpenChange(open === direction ? null : direction)}
                >
                  {direction}
                </Button>
              );

              // The holder is always there, so the button keeps its focus when the block starts or ends.
              // It is the child of the group, so it takes the joined edge of the group.
              return (
                <Hint key={direction} text={waits ? withdrawBlocked : null} className={direction === 'Withdraw' ? '[&>button]:rounded-l-none [&>button]:border-l-0' : '[&>button]:rounded-r-none'}>
                  {button}
                </Hint>
              );
            })}
          </ButtonGroup>
        </Hint>
      </PopoverAnchor>
      <PopoverContent
        ref={content}
        align="end"
        aria-label="Move DGS"
        className="flex w-72 flex-col gap-2.5 rounded-lg"
        onOpenAutoFocus={(event) => {
          outside.current = false;
          // A fix button (a preset) opens the popover with the amount ready: the field takes the focus, not the Deposit radio.
          if (form.preset !== null) {
            event.preventDefault();
            content.current?.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          // The focus returns to the row button that opened the popover, also after Escape. After an outside press, the pressed element keeps it.
          if (outside.current) {
            return;
          }
          event.preventDefault();
          anchor.current?.querySelector<HTMLElement>(`[data-testid="move-${opener.current.toLowerCase()}-${name}"]`)?.focus();
        }}
        onInteractOutside={(event) => {
          // A press on the row buttons is not an outside press: the buttons open, switch or close the popover.
          if (event.target instanceof Node && anchor.current?.contains(event.target) === true) {
            event.preventDefault();
          } else {
            outside.current = true;
          }
        }}
      >
        {open === null ? null : <MoveForm key={`${open}:${form.preset === null ? '' : form.preset.amount}`} start={open} {...form} />}
      </PopoverContent>
    </Popover>
  );
};
