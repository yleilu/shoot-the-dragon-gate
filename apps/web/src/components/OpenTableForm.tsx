import { useAtomValue } from 'jotai';
import { useState } from 'react';
import type { ConsoleRefusal, OpenLogEntry } from '@/chain/types';
import { Hint } from '@/components/Hint';
import { openedTableLabel } from '@/components/OpenLog';
import { ReactionLines } from '@/components/ReactionLines';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { checkAmountText } from '@/game/amount-text';
import { formatTon } from '@/game/format';
import { hintOf } from '@/game/hints';
import { amountReaction, openReaction, sendingReaction } from '@/game/reactions';
import type { Reaction } from '@/game/reactions';
import { cn } from '@/lib/utils';
import { chainAtom, snapshotAtom } from '@/state/atoms';

// Design values of the console (demo.md *Open a table form*).
const TURN_TIMES = [5, 15, 30, 60] as const;

// The stepper bounds go one step past the contract range, so that the lobby can refuse a value.
const STEPPERS = [
  { key: 'deckCount', label: 'Deck count', min: 0, max: 16 },
  { key: 'minPlayers', label: 'Min players', min: 1, max: 11 },
  { key: 'maxSeats', label: 'Max seats', min: 1, max: 11 },
] as const;

type StepperKey = (typeof STEPPERS)[number]['key'];

const DEFAULT_COUNTS: Readonly<Record<StepperKey, number>> = { deckCount: 1, minPlayers: 2, maxSeats: 6 };

const DEFAULT_BLIND = '1';

const DEFAULT_TURN_TIME = 30;

const LABEL = 'text-[13px] text-muted-foreground';

interface StepperProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
}

// A stepper button at the end of its range is disabled, and its hint tells why (demo.md *Disabled controls*).
const stepperHint = (label: string, value: number, atEnd: boolean): string | null =>
  atEnd ? hintOf('stepper', { label, value: String(value) }) : null;

const Stepper = ({ label, value, min, max, onChange }: StepperProps): React.JSX.Element => (
  <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2.5">
    <span className={LABEL}>{label}</span>
    <div role="group" aria-label={label} className="grid grid-cols-[32px_minmax(0,1fr)_32px] overflow-hidden rounded-md border border-input">
      <Hint text={stepperHint(label, value, value <= min)} className="border-r border-input">
        <Button
          variant="ghost"
          size="icon-sm"
          className="flex-auto rounded-none"
          aria-label="Decrease"
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </Button>
      </Hint>
      <output className="flex items-center justify-center bg-secondary font-mono text-[13px]">{value}</output>
      <Hint text={stepperHint(label, value, value >= max)} className="border-l border-input">
        <Button
          variant="ghost"
          size="icon-sm"
          className="flex-auto rounded-none"
          aria-label="Increase"
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </Button>
      </Hint>
    </div>
  </div>
);

/** The result line of the form: the reaction to the last open, and the query id of a sent open. */
const OpenResult = ({ reaction, queryId }: { readonly reaction: Reaction; readonly queryId: bigint | null }): React.JSX.Element => (
  <div className="flex items-baseline gap-2.5 text-[13px]">
    {reaction.kind === 'refused' && queryId !== null ? <span className="font-mono font-bold">TableOpenRefused ·</span> : null}
    <ReactionLines reaction={reaction} testId="open-result" />
    {queryId === null ? null : <span className="ml-auto text-muted-foreground">query {queryId.toString()}</span>}
  </div>
);

interface OpenState {
  readonly reaction: Reaction;
  /** The query id of the sent open, or `null` for a console refusal and while it waits. */
  readonly queryId: bigint | null;
}

/**
 * The Open a table area of the lobby page (demo.md *Open a table form*). It sends each value as the
 * tester sets it, and the lobby checks it. The chain connection adds the TON of the open by itself.
 */
export const OpenTableForm = (): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const { players } = useAtomValue(snapshotAtom);
  const [opener, setOpener] = useState(() => (players.length === 0 ? '' : players[0].name));
  const [blindText, setBlindText] = useState(DEFAULT_BLIND);
  const [turnTime, setTurnTime] = useState(DEFAULT_TURN_TIME);
  const [counts, setCounts] = useState(DEFAULT_COUNTS);
  const [open, setOpen] = useState<OpenState | null>(null);
  const sending = open !== null && open.reaction.kind === 'sending';

  const resultOf = (sent: OpenLogEntry | ConsoleRefusal): OpenState => {
    if ('result' in sent && sent.result.ok) {
      const label = openedTableLabel(sent.result.table, chain.snapshot().tables);

      return { reaction: { kind: 'ok', text: `${label} is open` }, queryId: sent.queryId };
    }

    return { reaction: openReaction(sent, opener), queryId: 'result' in sent ? sent.queryId : null };
  };

  // The blind field follows the amount rules of demo.md *Reactions*, with no zero check.
  const send = (): void => {
    const blind = checkAmountText(blindText, { zeroCheck: false });
    if (!blind.ok) {
      setOpen({ reaction: amountReaction(blind, 'open'), queryId: null });

      return;
    }
    setOpen({ reaction: sendingReaction(), queryId: null });
    chain.openTable(opener, { blind: blind.amount, turnTime, ...counts }).then(
      (sent) => setOpen(resultOf(sent)),
      (error: unknown) => {
        setOpen(null);
        console.error('The open of a table failed: %o', error);
      },
    );
  };

  return (
    <article
      data-testid="open-form"
      aria-labelledby="open-form-heading"
      className="flex min-w-[340px] flex-[2_1_0] flex-col overflow-hidden rounded-lg border bg-card"
    >
      <div className="flex items-baseline gap-2.5 border-b px-[18px] py-3.5">
        <h2 id="open-form-heading" className="font-semibold">
          Open a table
        </h2>
        <span className="text-xs text-muted-foreground">sends OpenTable to the lobby</span>
      </div>
      <div className="flex flex-auto flex-col gap-3 px-[18px] py-4">
        <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2.5">
          <span id="open-opener" className={LABEL}>
            Opener
          </span>
          <Select value={opener} onValueChange={setOpener}>
            <SelectTrigger size="sm" aria-labelledby="open-opener" className="w-full bg-secondary">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {players.map(({ name, ton }) => (
                <SelectItem key={name} value={name}>
                  {name} <span className="font-mono text-muted-foreground">· {formatTon(ton, 2)} TON</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5">
          <label htmlFor="open-blind" className={LABEL}>
            Blind (DGS)
          </label>
          <Input
            id="open-blind"
            inputMode="decimal"
            autoComplete="off"
            className="h-8 bg-secondary font-mono"
            value={blindText}
            onChange={(event) => setBlindText(event.target.value)}
          />
        </div>
        <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2.5">
          <span id="open-turn-time" className={LABEL}>
            Turn time
          </span>
          <div
            role="group"
            aria-labelledby="open-turn-time"
            className="grid grid-cols-4 overflow-hidden rounded-md border border-input bg-secondary"
          >
            {TURN_TIMES.map((seconds) => (
              <Button
                key={seconds}
                variant="ghost"
                size="sm"
                aria-pressed={turnTime === seconds}
                className={cn(
                  'rounded-none border-r border-input last:border-r-0',
                  turnTime === seconds ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : '',
                )}
                onClick={() => setTurnTime(seconds)}
              >
                {seconds} s
              </Button>
            ))}
          </div>
        </div>
        {STEPPERS.map(({ key, label, min, max }) => (
          <Stepper
            key={key}
            label={label}
            value={counts[key]}
            min={min}
            max={max}
            onChange={(value) => setCounts((previous) => ({ ...previous, [key]: value }))}
          />
        ))}
        <p className="text-xs text-muted-foreground">
          The console sends each value as it is. The lobby checks it and refuses a bad value with its code.
        </p>
        {open === null ? null : <OpenResult reaction={open.reaction} queryId={open.queryId} />}
        <div className="mt-auto pt-1">
          <Hint text={sending ? hintOf('openButton') : null} className="flex w-full">
            <Button size="lg" className="w-full font-semibold" disabled={sending} onClick={send}>
              Open table
            </Button>
          </Hint>
        </div>
      </div>
    </article>
  );
};
