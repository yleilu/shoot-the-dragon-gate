import { useAtom, useAtomValue } from 'jotai';
import type { ConsoleRefusal, OpenLogEntry, PendingOpen } from '@/chain/types';
import { Hint } from '@/components/Hint';
import { openedTableLabel } from '@/components/OpenLog';
import { PendingButton } from '@/components/PendingButton';
import { ReactionLines } from '@/components/ReactionLines';
import { StaleValue } from '@/components/StaleValue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { WalletValue } from '@/components/WalletValue';
import { checkAmountText } from '@/game/amount-text';
import { isOffline } from '@/game/channel';
import { formatClock, formatTonOrDash } from '@/game/format';
import { SHORT_TURN_TIME_HINT, hintOf } from '@/game/hints';
import { amountReaction, openReaction, sendingReaction } from '@/game/reactions';
import { cn } from '@/lib/utils';
import { chainAtom, openFormAtom, openResultAtom, snapshotAtom } from '@/state/atoms';
import type { OpenFormValues, OpenResult } from '@/state/atoms';

// Design values of the console (demo.md *Open a table form*).
const TURN_TIMES = [5, 15, 30, 60] as const;
const SHORT_TURN_TIME = 5;

// The stepper bounds go one step past the contract range, so that the lobby can refuse a value.
const STEPPERS = [
  { key: 'deckCount', label: 'Deck count', min: 0, max: 16 },
  { key: 'minPlayers', label: 'Min players', min: 1, max: 11 },
  { key: 'maxSeats', label: 'Max seats', min: 1, max: 11 },
] as const;

const LABEL = 'text-[13px] text-muted-foreground';

interface StepperProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
}

// A stepper button at the end of its range is disabled (`aria-disabled`), and its hint tells why (demo.md *Disabled controls*).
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
          aria-disabled={value <= min ? true : undefined}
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
          aria-disabled={value >= max ? true : undefined}
          onClick={() => onChange(value + 1)}
        >
          +
        </Button>
      </Hint>
    </div>
  </div>
);

/**
 * The result line of the form: the reaction to the last open, and the query id of a sent open. The
 * reaction area stays in the page before the first open, so that a screen reader sees its changes.
 * With no open it takes no room.
 */
const OpenResultLine = ({ open }: { readonly open: OpenResult | null }): React.JSX.Element => (
  <div className={open === null ? 'absolute' : 'flex flex-col gap-1 text-[13px]'}>
    <div className="flex items-baseline gap-2.5">
      <ReactionLines reaction={open === null ? null : open.reaction} testId="open-result" lead={open?.lead} />
      {open === null || open.queryId === null ? null : <span className="ml-auto text-muted-foreground">query {open.queryId.toString()}</span>}
    </div>
    {open === null ? null : (
      <span data-testid="open-result-params" className="font-mono text-xs text-muted-foreground">
        Sent: deck count {open.params.counts.deckCount} · min players {open.params.counts.minPlayers} · max seats {open.params.counts.maxSeats} · blind{' '}
        {open.params.blindText} · turn time {open.params.turnTime} s
      </span>
    )}
  </div>
);

// The hint of the open button holds the expiry time of the open, so it shows when that time is known (demo.md *Disabled controls*).
// WIP not final: docs/specs/demo.md Disabled controls, open button, tracked in M5+ — no hint of the open button while the relay has not accepted the open, before the expiry time of its message is known
const openButtonHint = (pendingOpen: PendingOpen | null): string | null =>
  pendingOpen === null ? null : hintOf('openButton', { expiry: formatClock(pendingOpen.expiresAt) });
// WIP end: docs/specs/demo.md Disabled controls, open button

/**
 * The Open a table area of the lobby page (demo.md *Open a table form*). It sends each value as the
 * tester sets it, and the lobby checks it. The chain connection adds the TON of the open by itself.
 */
export const OpenTableForm = (): React.JSX.Element => {
  const chain = useAtomValue(chainAtom);
  const { players, pendingOpen, connecting, consoleChannel, mode } = useAtomValue(snapshotAtom);
  const [values, setValues] = useAtom(openFormAtom);
  const { blindText, turnTime, counts } = values;
  const opener = values.opener === '' && players.length > 0 ? players[0].name : values.opener;
  const setOpener = (name: string): void => setValues((previous) => ({ ...previous, opener: name }));
  const setBlindText = (text: string): void => setValues((previous) => ({ ...previous, blindText: text }));
  const setTurnTime = (seconds: number): void => setValues((previous) => ({ ...previous, turnTime: seconds }));
  const [open, setOpen] = useAtom(openResultAtom);
  const sending = open !== null && open.reaction.kind === 'sending';
  const keysUnreadable = chain.testKeys?.unreadable === true;
  const openHint = keysUnreadable ? hintOf('unreadableKeys') : connecting ? hintOf('connecting') : sending ? openButtonHint(pendingOpen) : null;

  const resultOf = (sent: OpenLogEntry | ConsoleRefusal, shown: OpenFormValues): OpenResult => {
    if ('result' in sent && sent.result.ok) {
      const label = openedTableLabel(sent.result.table, chain.snapshot().tables);

      return { reaction: { kind: 'ok', text: `${label} is open` }, params: shown, queryId: sent.queryId };
    }

    if (!('result' in sent)) {
      return { reaction: openReaction(sent, opener, mode), params: shown, queryId: null };
    }
    // C8 OpenNoReply has no TableOpenRefused, because the lobby sent no message (demo.md *Reaction layout*).
    const lead = 'exitCode' in sent.result && sent.result.exitCode !== null ? 'TableOpenRefused ·' : undefined;

    return { reaction: openReaction(sent, opener, mode), params: shown, queryId: sent.queryId, lead };
  };

  // The blind field follows the amount rules of demo.md *Reactions*, with no zero check.
  const send = (): void => {
    const blind = checkAmountText(blindText, { zeroCheck: false });
    if (!blind.ok) {
      setOpen({ reaction: amountReaction(blind, 'open', mode), params: { ...values, opener }, queryId: null });

      return;
    }
    const params = { blind: blind.amount, turnTime, ...counts };
    const shown = { ...values, opener };
    setOpen({ reaction: sendingReaction(), params: shown, queryId: null, waiting: { opener, params } });
    chain.openTable(opener, params).then(
      (sent) => setOpen(resultOf(sent, shown)),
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
                  {name}{' '}
                  <span className="font-mono text-muted-foreground">
                    · <WalletValue text={formatTonOrDash(ton, 2)} reading={ton === null} stale={isOffline(consoleChannel)} /> TON
                  </span>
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
              // In testnet mode, the choice 5 s has a hint (demo.md *Open a table form*).
              <Hint
                key={seconds}
                text={mode === 'testnet' && seconds === SHORT_TURN_TIME ? SHORT_TURN_TIME_HINT : null}
                className="border-r border-input last:border-r-0"
              >
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={turnTime === seconds}
                  className={cn(
                    'w-full rounded-none',
                    turnTime === seconds ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : '',
                  )}
                  onClick={() => setTurnTime(seconds)}
                >
                  {seconds} s
                </Button>
              </Hint>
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
            onChange={(value) => setValues((previous) => ({ ...previous, counts: { ...previous.counts, [key]: value } }))}
          />
        ))}
        <p className="text-xs text-muted-foreground">
          The console sends each value as it is. The lobby checks it and refuses a bad value with its code.
        </p>
        <OpenResultLine open={open} />
        <div className="mt-auto pt-1">
          {/* The open button shows a spinner until the reply of the lobby (demo.md *Reactions*, **Pending actions**). */}
          <PendingButton size="lg" className="w-full font-semibold" hintClassName="flex w-full" pending={sending} hint={openHint} onClick={send}>
            Open table
          </PendingButton>
        </div>
      </div>
    </article>
  );
};
