import type { Choice } from '@/chain/types';
import { SegmentedChoice } from '@/components/SegmentedChoice';
import { RANK_NAMES } from '@/game/cards';
import { hintOf } from '@/game/hints';

interface ChoicePickerProps {
  /** The rank of the two equal gates. */
  readonly gateRank: number;
  readonly choice: Choice;
  /** The deadline lock: the choice is disabled. */
  readonly locked: boolean;
  readonly onChoice: (choice: Choice) => void;
}

const LAST_RANK = RANK_NAMES.length - 1;

const rankRange = (from: number, to: number): string =>
  from > to ? 'no rank' : `${RANK_NAMES[from]} to ${RANK_NAMES[to]}`;

const isChoice = (value: string): value is Choice => value === 'high' || value === 'low';

/**
 * The High or Low choice of the on-turn card for equal gate ranks (demo.md *On-turn card*). The
 * choice always has a value, so Shoot never waits for it.
 */
export const ChoicePicker = ({ gateRank, choice, locked, onChoice }: ChoicePickerProps): React.JSX.Element => {
  const sides = [
    { value: 'high', label: 'High', ranks: rankRange(gateRank + 1, LAST_RANK) },
    { value: 'low', label: 'Low', ranks: rankRange(0, gateRank - 1) },
  ] as const;

  return (
    <SegmentedChoice
      label="High or Low"
      value={choice}
      locked={locked}
      onValue={(value) => {
        if (isChoice(value)) {
          onChoice(value);
        }
      }}
      options={sides.map(({ value, label, ranks }) => ({ value, label, detail: ranks, hint: locked ? hintOf('deadlineLock') : null }))}
    />
  );
};
