import { useId, useState } from 'react';
import type { ActionResult, TableView, TestControls } from '@/chain/types';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cardLabel, isAdjacent, RANK_NAMES } from '@/game/cards';
import { resultLine, resultText } from '@/game/outcome';
import { pickCardValues } from '@/game/suits';
import { cn } from '@/lib/utils';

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

const HINT = 'Production build: this table has no next-card queue';

const isPreset = ({ gate1, gate2, hit }: Ranks, preset: Preset): boolean =>
  preset.gate1 === gate1 && preset.gate2 === gate2 && (preset.hit === null || preset.hit === hit);

const applyPreset = ({ hit }: Ranks, preset: Preset): Ranks => ({
  gate1: preset.gate1,
  gate2: preset.gate2,
  hit: preset.hit ?? hit,
});

const messageText = (sent: ActionResult): string => (sent.ok ? 'accepted' : `${sent.exitCode} ${sent.name}`);

const queueText = (queue: readonly number[]): string =>
  queue.length > 0 ? `set · ${queue.length} cards` : 'empty · the draws use random()';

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
      <select
        id={id}
        value={rank}
        disabled={disabled}
        className="h-8 rounded-md border border-input bg-input/30 px-2 font-mono text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40"
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {RANK_NAMES.map((name, index) => (
          <option key={name} value={index} className="bg-popover">
            {name}
          </option>
        ))}
      </select>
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
 * lobby table, the button is disabled and a hint shows why.
 */
export const NextCardsPopover = ({ table, testControls }: NextCardsPopoverProps): React.JSX.Element => {
  const [ranks, setRanks] = useState<Ranks>({ gate1: 2, gate2: 8, hit: 4 });
  const [message, setMessage] = useState<ActionResult | null>(null);
  const { gate1, gate2, hit } = ranks;
  const adjacent = isAdjacent(gate1, gate2);
  const drawRanks = adjacent ? [gate1, gate2] : [gate1, gate2, hit];
  // The suit of each card is the lowest suit that the shoe copy holds, in the order of the draws.
  const values = pickCardValues(drawRanks, table.shoeCopy);
  const result = resultText(resultLine(gate1, gate2, adjacent ? null : hit));
  const send = (cards: readonly number[]): void => {
    setMessage(null);
    testControls.setNextCards(table.address, cards).then(
      setMessage,
      (error: unknown) => {
        console.error('The SetNextCards of the next cards control failed: %o', error);
      },
    );
  };

  return (
    <div className="flex items-center gap-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" disabled={!table.isTestTable}>
            Next cards…
            {table.queueCopy.length > 0 ? (
              <span data-testid="next-cards-mark" className="font-mono text-[11px] text-muted-foreground">
                · set
              </span>
            ) : null}
          </Button>
        </PopoverTrigger>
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
              <span className="font-mono">{values.map(cardLabel).join(' ')}</span> · {result}
            </span>
          </p>
          {message === null ? null : (
            <p className="font-mono text-xs">
              {message.ok ? null : '⚠ '}
              <span data-testid="next-cards-message">{messageText(message)}</span>
            </p>
          )}
          <div className="flex items-center gap-2">
            <span data-testid="queue-status" className="text-xs text-muted-foreground">
              {queueText(table.queueCopy)}
            </span>
            <div className="flex-auto" />
            <Button variant="outline" size="sm" onClick={() => send([])}>
              Clear
            </Button>
            <Button size="sm" onClick={() => send(values)}>
              Send
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {table.isTestTable ? null : (
        <span data-testid="next-cards-hint" className="text-xs text-muted-foreground">
          {HINT}
        </span>
      )}
    </div>
  );
};
