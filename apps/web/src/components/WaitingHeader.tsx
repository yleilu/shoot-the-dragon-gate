interface WaitingHeaderProps {
  readonly name: string;
  /** The round id of the past round, or `null` for a removal screen with no round. */
  readonly roundId: bigint | null;
  /** The chip: a word of the Outcome column of the round history. */
  readonly outcome: 'no move' | 'timeout' | 'seat removed';
}

/**
 * The header of a waiting screen (demo.md *On-turn card*, **Waiting-screen frame**): the name, the
 * round id and the outcome chip. The avatar has an outline, not the fill of the turn screen.
 */
export const WaitingHeader = ({ name, roundId, outcome }: WaitingHeaderProps): React.JSX.Element => (
  <header className="flex items-center gap-2.5 border-b px-[18px] py-3.5">
    <span
      aria-hidden="true"
      className="flex size-8 items-center justify-center rounded-lg border-2 border-[#a1a1aa] text-sm font-bold text-[#52525b]"
    >
      {name.slice(0, 1)}
    </span>
    <span data-testid="waiting-header" className="font-semibold">
      {roundId === null ? `${name} · ` : `${name} · round ${roundId.toString()} · `}
      <span className="font-normal text-muted-foreground">{outcome}</span>
    </span>
  </header>
);
