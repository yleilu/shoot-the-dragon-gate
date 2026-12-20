import type { MaintainerState, ReadyTableView } from '@/chain/types';

/**
 * The next action for the tester, from the first rule that matches (demo.md *Round area*, **Next step line**).
 *
 * @param table - The table of the page.
 * @param chainTime - The chain time in Unix seconds.
 * @param maintainerState - The state of the maintainer wallet.
 * @param waitLabel - The label of the button that the on-turn card waits for, or `null`.
 * @returns The text of the next step line.
 */
export const nextStepText = (
  table: ReadyTableView,
  chainTime: number,
  maintainerState: MaintainerState,
  waitLabel: string | null,
): string => {
  const { turn, seats, config } = table;
  const expired = turn !== null && chainTime >= turn.deadline;
  if (expired && maintainerState === 'too low') {
    return 'Press "Faucet +10 TON" in the status bar. The maintainer cannot pay for the Timeout.';
  }
  if (expired) {
    return `Wait for the Timeout of ${turn.player}. The maintainer sends it.`;
  }
  if (waitLabel !== null) {
    return `Click "${waitLabel}" on the on-turn card`;
  }
  if (seats.length < config.minPlayers) {
    return `Join more players: ${seats.length} seated, ${config.minPlayers} needed.`;
  }

  return turn === null ? 'Wait for the next round.' : `Shoot or Pass for ${turn.player}.`;
};

interface NextStepLineProps {
  readonly table: ReadyTableView;
  readonly chainTime: number;
  readonly maintainerState: MaintainerState;
  readonly waitLabel: string | null;
}

/** The next step line at the top of the round area (demo.md *Round area*). */
export const NextStepLine = ({ table, chainTime, maintainerState, waitLabel }: NextStepLineProps): React.JSX.Element => (
  <div className="flex items-center gap-2.5 rounded-md border bg-secondary px-3 py-2.5">
    <span className="text-xs font-semibold text-muted-foreground">Next step</span>
    <span data-testid="next-step" className="text-[13px]">
      {nextStepText(table, chainTime, maintainerState, waitLabel)}
    </span>
  </div>
);
