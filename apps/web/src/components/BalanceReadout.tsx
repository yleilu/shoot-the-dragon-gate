import { StaleValue } from '@/components/StaleValue';
import { WalletValue } from '@/components/WalletValue';
import { formatDgs, formatDgsOrDash, formatTonOrDash } from '@/game/format';

interface BalanceReadoutProps {
  readonly name: string;
  /** The TON balance of the player wallet in nanoTON, or `null` while the console did not read it yet. */
  readonly ton: bigint | null;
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
// The numbers use Geist Mono (the slot), the labels use Geist.
const AMOUNT_SLOT = 'inline-block w-[7ch] truncate align-bottom text-right font-mono tabular-nums';
// The TON balance of a wallet is small (the faucet adds 10 TON): the slot holds 3 digits, the point and 2 decimals.
const TON_SLOT = 'inline-block w-[6ch] truncate align-bottom text-right font-mono tabular-nums';

/**
 * The balance readout of a player row: "TON <n> · Wallet <n> DGS → Table <n> DGS" as plain text, not a
 * button (demo.md *Page layout*). A wallet balance that the console did not read yet shows a dash
 * with the hint "Reading the wallet…".
 */
export const BalanceReadout = ({ name, ton, dgs, balance, consoleStale, tableStale }: BalanceReadoutProps): React.JSX.Element => (
  <span data-testid={`balance-readout-${name}`} className="flex shrink-0 items-center text-[11px] whitespace-pre">
    <span className="text-muted-foreground">TON </span>
    <WalletValue
      testId={`ton-balance-${name}`}
      text={formatTonOrDash(ton, 2)}
      reading={ton === null}
      stale={consoleStale}
      title={formatTonOrDash(ton, 2)}
      className={TON_SLOT}
    />
    <span className="text-muted-foreground"> · Wallet </span>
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
