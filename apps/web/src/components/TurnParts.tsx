import { PlayerName } from '@/components/PlayerName';
import { WalletValue } from '@/components/WalletValue';
import { playerLabel } from '@/game/format';

// The parts that the turn screen and the predicted turn screen of the on-turn card share (demo.md *On-turn card*).

interface TurnHeaderProps {
  readonly player: string;
  /** The player names by raw address. */
  readonly names: ReadonlyMap<string, string>;
  /** The place of the seat of the player, from 1. */
  readonly place: number;
  /** True while an overlay covers the header. */
  readonly inert?: boolean;
  /** The pending mark of a predicted turn, after the seat. */
  readonly mark?: React.ReactNode;
  /** The time readout at the end of the header. */
  readonly children: React.ReactNode;
}

/** The header "<name>'s turn" with the avatar and the seat of the player. */
export const TurnHeader = ({ player, names, place, inert = false, mark = null, children }: TurnHeaderProps): React.JSX.Element => (
  <header inert={inert} className="flex items-center gap-2.5 border-b px-[18px] py-3.5">
    <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-[#d4d4d8] text-sm font-bold text-[#18181b]">
      {playerLabel(player, names).slice(0, 1)}
    </span>
    <span className="font-semibold">
      <PlayerName testId="turn-player" player={player} names={names} />&apos;s turn
    </span>
    <span className="font-mono text-xs text-muted-foreground">seat {place}</span>
    {mark}
    <span className="flex-auto" />
    {children}
  </header>
);

interface ReadoutProps {
  readonly label: string;
  readonly testId: string;
  readonly value: string;
  /** True while the console did not read the value yet. The value is a dash then. */
  readonly reading?: boolean;
  /** True while the channel that gave the value is offline. */
  readonly stale: boolean;
}

/** One readout of the on-turn card: Balance, Pot or Wallet. */
export const Readout = ({ label, testId, value, reading = false, stale }: ReadoutProps): React.JSX.Element => (
  <span>
    {label}{' '}
    <WalletValue testId={testId} text={value} reading={reading} stale={stale} className="text-foreground" />
  </span>
);
