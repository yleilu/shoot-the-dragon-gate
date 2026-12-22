import { useAtomValue, useSetAtom } from 'jotai';
import { useId, useState } from 'react';
import type { ActionResult, TableView, TestControls } from '@/chain/types';
import { Hint } from '@/components/Hint';
import { PendingButton } from '@/components/PendingButton';
import { ReactionLines } from '@/components/ReactionLines';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cardLabel, isAdjacent, RANK_NAMES } from '@/game/cards';
import { hintOf } from '@/game/hints';
import { queueText, resultLineText } from '@/game/next-cards-text';
import { resultLine, resultText } from '@/game/outcome';
import { nextCardsReaction, sendingReaction } from '@/game/reactions';
import type { Reaction } from '@/game/reactions';
import { pickCardValues } from '@/game/suits';
import { cn } from '@/lib/utils';
import { pendingAtom, pendingKey, snapshotAtom, trackPendingAtom } from '@/state/atoms';

/** The rank index (A = 0) of Gate 1, Gate 2 and the hit card. */
interface Ranks {
  readonly gate1: number;
  readonly gate2: number;
  readonly hit: number;
}

interface Preset {
  readonly label: string;
  readonly gate1: number;
  readonly gate2: number;
  /** `null` with adjacent gate ranks: the preset leaves the Hit card select unchanged. */
  readonly hit: number | null;
}

// The presets of demo.md *Next cards control*, as rank indexes (A = 0): Inside 3 9 5, Post 3 9 9,
// Equal 6 6 8, Adjacent 5 6.
const PRESETS: readonly Preset[] = [
  { label: 'Inside', gate1: 2, gate2: 8, hit: 4 },
  { label: 'Post', gate1: 2, gate2: 8, hit: 8 },
  { label: 'Equal', gate1: 5, gate2: 5, hit: 7 },
  { label: 'Adjacent', gate1: 4, gate2: 5, hit: null },
];

const SLOTS = [
  { label: 'Gate 1', key: 'gate1' },
  { label: 'Gate 2', key: 'gate2' },
  { label: 'Hit card', key: 'hit' },
] as const;

const isPreset = ({ gate1, gate2, hit }: Ranks, preset: Preset): boolean =>
  preset.gate1 === gate1 && preset.gate2 === gate2 && (preset.hit === null || preset.hit === hit);

const applyPreset = ({ hit }: Ranks, preset: Preset): Ranks => ({
  gate1: preset.gate1,
  gate2: preset.gate2,
  hit: preset.hit ?? hit,
});

interface RankSelectProps {
  readonly label: string;
  readonly rank: number;
  readonly disabled: boolean;
  readonly onChange: (rank: number) => void;
}

const RankSelect = ({ label, rank, disabled, onChange }: RankSelectProps): React.JSX.Element => {
  const id = useId();

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[11px] text-muted-foreground">
        {label}
      </label>
      <Hint text={disabled ? hintOf('hitCard') : null} className="flex">
        <select
          id={id}
          value={rank}
          aria-disabled={disabled ? true : undefined}
          className="h-8 flex-auto rounded-md border border-input bg-input/30 px-2 font-mono text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:opacity-40"
          // A disabled select stays in the tab order, and no key changes its rank or opens its list.
          onKeyDown={(event) => {
            if (disabled && event.key !== 'Tab') {
              event.preventDefault();
            }
          }}
          onChange={(event) => {
            if (!disabled) {
              onChange(Number(event.target.value));
            }
          }}
        >
          {RANK_NAMES.map((name, index) => (
            <option key={name} value={index} className="bg-popover">
              {name}
            </option>
          ))}
        </select>
      </Hint>
    </div>
  );
};

interface NextCardsPopoverProps {
  readonly table: TableView;
  readonly testControls: TestControls;
}

/**
 * The next cards control (demo.md *Next cards control*): the button "Next cards…" with a popover
 * below it. The popover sets the cards of the next round through `SetNextCards`. On the page of a
 * lobby table, the button is disabled, and its hint shows why. The message result shows "accepted"
 * or the reaction to the refusal.
 */
export const NextCardsPopover = ({ table, testControls }: NextCardsPopoverProps): React.JSX.Element => {
  const [ranks, setRanks] = useState<Ranks>({ gate1: 2, gate2: 8, hit: 4 });
  const { gate1, gate2, hit } = ranks;
  const adjacent = isAdjacent(gate1, gate2);
  const drawRanks = adjacent ? [gate1, gate2] : [gate1, gate2, hit];
  // The suit of each card is the lowest suit that the shoe copy holds, in the order of the draws.
  const values = pickCardValues(drawRanks, table.shoeCopy);
  const result = resultText(resultLine(gate1, gate2, adjacent ? null : hit));
  // The ranks of the last Send of the popover. A refusal with 1702 names the rank that the shoe no longer holds.
  const [sentRanks, setSentRanks] = useState<readonly number[]>([]);
  // Send and Clear are each pending until the result of their SetNextCards. While one waits, the message result shows "sending".
  const pending = useAtomValue(pendingAtom);
  const { mode } = useAtomValue(snapshotAtom);
  const trackPending = useSetAtom(trackPendingAtom);
  const sendKey = pendingKey('nextCards', table.address, 'Send');
  const clearKey = pendingKey('nextCards', table.address, 'Clear');
  const messageOf = (): Reaction | null => {
    if (pending.has(sendKey) || pending.has(clearKey)) {
      return sendingReaction();
    }

    return table.nextCardsResult === null ? null : nextCardsReaction(table.nextCardsResult, sentRanks, table.shoeCopy, mode);
  };
  const message = messageOf();
  const report = (key: string, sent: Promise<ActionResult>): void => {
    trackPending(key, sent);
    sent.catch((error: unknown) => {
      console.error('The SetNextCards of the next cards control failed: %o', error);
    });
  };

  return (
    <div className="flex items-center gap-2">
      <Popover>
        <Hint text={table.isTestTable ? null : hintOf('nextCards')}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" aria-disabled={table.isTestTable ? undefined : true}>
              Next cards…
              {table.queueCopy.length > 0 ? (
                <span data-testid="next-cards-mark" className="font-mono text-[11px] text-muted-foreground">
                  · set
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
        </Hint>
        <PopoverContent
          data-testid="next-cards-popover"
          aria-label="Next cards"
          side="bottom"
          align="start"
          sideOffset={8}
          className="flex w-[340px] flex-col gap-3 rounded-xl p-3.5"
        >
          <span className="text-[13px] font-semibold">Next round cards</span>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <Button
                key={preset.label}
                variant="outline"
                size="xs"
                aria-pressed={isPreset(ranks, preset)}
                className={cn(isPreset(ranks, preset) && 'border-[var(--acc-line)] text-[var(--acc)]')}
                onClick={() => setRanks(applyPreset(ranks, preset))}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {SLOTS.map(({ label, key }) => (
              <RankSelect
                key={key}
                label={label}
                rank={ranks[key]}
                disabled={key === 'hit' && adjacent}
                onChange={(rank) => setRanks((current) => ({ ...current, [key]: rank }))}
              />
            ))}
          </div>
          <p className="text-xs">
            <span className="text-muted-foreground">Result:</span>{' '}
            <span data-testid="next-cards-result">
              {resultLineText(values.map(cardLabel).join(' '), result, table.turn !== null)}
            </span>
          </p>
          {/* The message area stays in the page, so that a screen reader sees its changes. With no message it takes no room. */}
          <ReactionLines reaction={message} testId="next-cards-message" className={message === null ? 'absolute' : undefined} />
          <div className="flex items-center gap-2">
            <span data-testid="queue-status" className="text-xs text-muted-foreground">
              {queueText(table.queueCopy, table.queueFiller)}
            </span>
            <div className="flex-auto" />
            <PendingButton
              variant="outline"
              size="sm"
              pending={pending.has(clearKey)}
              onClick={() => report(clearKey, testControls.setNextCards(table.address, []))}
            >
              Clear
            </PendingButton>
            <PendingButton
              size="sm"
              pending={pending.has(sendKey)}
              onClick={() => {
                setSentRanks(drawRanks);
                report(sendKey, testControls.sendNextCards(table.address, drawRanks));
              }}
            >
              Send
            </PendingButton>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
};
