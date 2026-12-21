import { Hint } from '@/components/Hint';
import { StaleValue } from '@/components/StaleValue';

/** The hint of a balance that the console did not read yet (demo.md *Page layout*, area 4). */
export const READING_WALLET_HINT = 'Reading the wallet…';

interface WalletValueProps {
  /** The `data-testid` of the value, if the value has one. */
  readonly testId?: string;
  /** The text of the balance: a number, or a dash while `reading` is true. */
  readonly text: string;
  /** True while the console did not read the balance yet. */
  readonly reading: boolean;
  /** True while the channel that gave the balance is offline. A balance that is not read yet has no old value, so it never mutes. */
  readonly stale: boolean;
  readonly className?: string;
  /** The hint of the browser, for example the whole number of a shortened balance. */
  readonly title?: string;
}

/**
 * The balance of a wallet. A balance that the console did not read yet shows a dash with the hint
 * "Reading the wallet…". The dash is no old value, so it shows in the normal color.
 */
export const WalletValue = ({ testId, text, reading, stale, className, title }: WalletValueProps): React.JSX.Element =>
  reading ? (
    <Hint text={READING_WALLET_HINT}>
      <span data-testid={testId} title={title} className={className}>
        {text}
      </span>
    </Hint>
  ) : (
    <StaleValue stale={stale}>
      <span data-testid={testId} title={title} className={className}>
        {text}
      </span>
    </StaleValue>
  );
