import { Fragment } from 'react';
import type { ChannelState, MaintainerStatus, Mode, ReadyTableView } from '@/chain/types';
import { timeoutSentence } from '@/game/card-wait';
import { countdownText } from '@/game/countdown';
import type { Countdown } from '@/game/countdown';
import { StaleValue } from '@/components/StaleValue';
import { formatClock, playerLabel } from '@/game/format';
import { shownSeats } from '@/game/prediction';
import type { ShownTurn } from '@/game/prediction';

/** The inputs of the Next step line (demo.md *Round area*, item 1). */
export interface NextStepInput {
  readonly table: ReadyTableView;
  /** The shown turn: the confirmed turn, or the predicted turn. `null` when the shown copy has no turn. */
  readonly turn: ShownTurn | null;
  /** The turn countdown of the page, or `null` when no turn waits. */
  readonly countdown: Countdown | null;
  readonly mode: Mode;
  readonly maintainer: MaintainerStatus;
  /** The label of the button of the shown waiting screen, or `null` when the turn screen shows. */
  readonly shownLabel: string | null;
  /** The number of waiting screens after the shown screen (`<K>` of the lag line). */
  readonly screensAfter: number;
  /** The table channel in testnet mode, or `null`. */
  readonly tableChannel: ChannelState | null;
  /** The player name of each address. */
  readonly names: ReadonlyMap<string, string>;
}

/** The Next step line: the rule that applies, its text and two flags for the style. */
export interface NextStep {
  readonly rule: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  /** The text. The mark ⚠ is in the text only. */
  readonly text: string;
  /** The countdown text inside `text`, or `null` when `text` holds none. The line puts it in a timer. */
  readonly timer: string | null;
  /** True while rule 1 applies and the turn deadline is in the future. */
  readonly live: boolean;
  /** True at 10 s or less in rule 1, and after the turn deadline. A style flag only. */
  readonly warn: boolean;
  /** The player of the turn when the text names it by its short address, else `null`. The line shows the full address in the hint. */
  readonly unknown: { readonly label: string; readonly address: string } | null;
}

const WARN_SECONDS = 10;

const clickText = (label: string): string => `Click "${label}" on the on-turn card.`;

const droppedText = (channel: ChannelState): string =>
  `⚠ The table connection dropped ${channel.lastUpdate === null ? 'before the first update' : `at ${formatClock(channel.lastUpdate)}`}. The console connects again. The turn, the time left, the balances and the Timeout state can be old.`;

const screensText = (screensAfter: number, label: string): string =>
  screensAfter === 0
    ? `Click "${label}" to go to it.`
    : `${screensAfter} more ${screensAfter === 1 ? 'screen waits' : 'screens wait'} before it: click "${label}", or click "Skip to now" to go to the turn now.`;

const turnPlayerOf = (turn: ShownTurn | null): string | null => (turn === null ? null : turn.kind === 'confirmed' ? turn.turn.player : turn.player);

/**
 * The next action for the tester, from the first rule that matches (demo.md *Round area*, **Next step line**).
 *
 * @param input - The state of the table and of the page.
 * @returns The rule, the text and the style flags.
 */
export const nextStepText = (input: NextStepInput): NextStep => {
  const player = turnPlayerOf(input.turn);
  const label = player === null ? null : playerLabel(player, input.names);
  const unknown = player === null || label === null || label === player || input.names.has(player) ? null : { label, address: player };

  return { ...stepOf(input), unknown };
};

const stepOf = (input: NextStepInput): Omit<NextStep, 'unknown'> => {
  const { table, turn, countdown, mode, maintainer, shownLabel, screensAfter, tableChannel, names } = input;
  const { config } = table;
  // The seated players of the shown copy (demo.md *Predictions*, **Shown copy**).
  const seated = shownSeats(table).length;
  const turnPlayer = turnPlayerOf(turn);
  const offline = mode === 'testnet' && tableChannel !== null && !tableChannel.live;

  // Rule 1 text. Rule 0 already shows the mark ⚠, so the 10 s mark is left out after it.
  let rule1: { readonly text: string; readonly timer: string | null; readonly live: boolean; readonly warn: boolean } | null = null;
  if (shownLabel !== null && turnPlayer !== null && countdown !== null) {
    const player = playerLabel(turnPlayer, names);
    if (countdown.expired) {
      rule1 = {
        text: `⚠ ${player}'s turn is expired. ${timeoutSentence(mode, maintainer, table.timeoutFailing)} ${clickText(shownLabel)}`,
        timer: null,
        live: false,
        warn: true,
      };
    } else {
      const warn = countdown.seconds <= WARN_SECONDS;
      const timer = countdownText(countdown);
      const fact = `${player}'s turn runs · ${timer}. ${screensText(screensAfter, shownLabel)}`;
      rule1 = { text: warn && !offline ? `⚠ ${fact}` : fact, timer, live: true, warn };
    }
  }

  if (offline && tableChannel !== null) {
    const dropped = droppedText(tableChannel);

    return {
      rule: 0,
      text: rule1 === null ? dropped : `${dropped} ${rule1.text}`,
      timer: rule1?.timer ?? null,
      live: rule1?.live ?? false,
      warn: rule1?.warn ?? false,
    };
  }
  if (rule1 !== null) {
    return { rule: 1, ...rule1 };
  }
  if (shownLabel === null && countdown?.expired === true) {
    return { rule: 2, text: timeoutSentence(mode, maintainer, table.timeoutFailing), timer: null, live: false, warn: false };
  }
  if (shownLabel !== null && turn === null) {
    return { rule: 3, text: clickText(shownLabel), timer: null, live: false, warn: false };
  }
  if (seated < config.minPlayers) {
    return { rule: 4, text: `Join more players: ${seated} seated, ${config.minPlayers} needed.`, timer: null, live: false, warn: false };
  }
  if (turn !== null && turnPlayer !== null) {
    const player = playerLabel(turnPlayer, names);
    const text = turn.kind === 'predicted' ? `Wait for the chain to start the turn of ${player}.` : `Shoot or Pass for ${player}.`;

    return { rule: 5, text, timer: null, live: false, warn: false };
  }

  return { rule: 6, text: 'Wait for the next round.', timer: null, live: false, warn: false };
};

/** The text, with the short address of an unknown player in a span that holds the full address in its hint. */
const named = (text: string, unknown: NextStep['unknown']): React.ReactNode => {
  if (unknown === null || !text.includes(unknown.label)) {
    return text;
  }
  const [first = '', ...rest] = text.split(unknown.label);

  return (
    <>
      {first}
      {rest.map((part, index) => (
        <Fragment key={index}>
          <span title={unknown.address}>{unknown.label}</span>
          {part}
        </Fragment>
      ))}
    </>
  );
};

interface NextStepLineProps {
  readonly step: NextStep;
}

/** The next step line at the top of the round area (demo.md *Round area*). */
export const NextStepLine = ({ step }: NextStepLineProps): React.JSX.Element => {
  // The countdown text of rule 1 stands apart, in its own timer element (demo.md **Screen reader**).
  const at = step.timer === null ? -1 : step.text.indexOf(step.timer);
  const before = step.timer === null || at < 0 ? step.text : step.text.slice(0, at);
  const after = step.timer === null || at < 0 ? '' : step.text.slice(at + step.timer.length);
  // In rule 0 the time left is an upper limit, so the countdown shows in the muted color (demo.md **Turn countdown**).
  const stale = step.rule === 0;

  return (
    <div className="flex items-center gap-2.5 rounded-md border bg-secondary px-3 py-2.5">
      <span className="text-xs font-semibold text-muted-foreground">Next step</span>
      <span
        data-testid="next-step"
        aria-live="polite"
        className={`text-[13px] ${step.live || step.warn ? 'text-foreground' : ''} ${step.warn ? 'font-semibold' : ''}`}
      >
        {named(before, step.unknown)}
        {step.timer === null || at < 0 ? null : (
          <StaleValue stale={stale}>
            <span role="timer" className="font-mono">
              {step.timer}
            </span>
          </StaleValue>
        )}
        {named(after, step.unknown)}
      </span>
    </div>
  );
};
