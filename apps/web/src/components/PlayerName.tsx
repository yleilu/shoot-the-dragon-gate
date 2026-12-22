import { playerLabel } from '@/game/format';

interface PlayerNameProps {
  /** The player of a table view: a player name, or the raw address of a player whose key is not in this browser. */
  readonly player: string;
  readonly names: ReadonlyMap<string, string>;
  readonly testId?: string;
}

/** The name of a player. An unknown player shows as the short address, with the full address in the hint (demo.md *Page layout*, **Unknown player**). */
export const PlayerName = ({ player, names, testId }: PlayerNameProps): React.JSX.Element => {
  const label = playerLabel(player, names);

  return (
    <span data-testid={testId} title={label === player ? undefined : player}>
      {label}
    </span>
  );
};
