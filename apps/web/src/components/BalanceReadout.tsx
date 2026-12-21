import { StaleValue } from '@/components/StaleValue';
import { WalletValue } from '@/components/WalletValue';
import { formatDgs, formatDgsOrDash } from '@/game/format';

interface BalanceReadoutProps {
  readonly name: string;
  /** The wallet balance, or `null` while the console did not read it yet. */
  readonly dgs: bigint | null;
  /** The player balance in the table. */
  readonly balance: bigint;
  /** True while the console channel is offline: the wallet balance can be old. */
  readonly consoleStale: boolean;
  /** True while the table channel is offline: the player balance can be old. */
  readonly tableStale: boolean;
}

// demo.md *Reaction layout*: each number has a fixed width, so the readouts of all rows line up. The
// width holds 4 digits, the point and 2 decimals. A longer number shortens, and its title shows the whole number.
const AMOUNT_SLOT = 'inline-block w-[7ch] truncate align-bottom text-right tabular-nums';

/**
 * The balance readout of a player row: "Wallet <n> DGS → Table <n> DGS" as plain text, not a
 * button (demo.md *Page layout*). A wallet balance that the console did not read yet shows a dash
 * with the hint "Reading the wallet…".
 */
export const BalanceReadout = ({ name, dgs, balance, consoleStale, tableStale }: BalanceReadoutProps): React.JSX.Element => (
  <span data-testid={`balance-readout-${name}`} className="flex w-[38ch] shrink-0 items-center font-mono text-[11px] whitespace-pre">
    <span className="text-muted-foreground">Wallet </span>
    <WalletValue
      testId={`wallet-balance-${name}`}
      text={formatDgsOrDash(dgs)}
      reading={dgs === null}
      stale={consoleStale}
      title={formatDgsOrDash(dgs)}
      className={AMOUNT_SLOT}
    />
    <span className="text-muted-foreground"> DGS → Table </span>
    <StaleValue stale={tableStale}>
      <span data-testid={`table-balance-${name}`} title={formatDgs(balance)} className={AMOUNT_SLOT}>
        {formatDgs(balance)}
      </span>
    </StaleValue>
    <span className="text-muted-foreground"> DGS</span>
  </span>
);
