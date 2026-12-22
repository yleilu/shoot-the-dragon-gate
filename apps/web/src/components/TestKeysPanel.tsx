import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { chainAtom } from '@/state/atoms';

/**
 * The test keys area of the lobby page in testnet mode (`demo.md` *Wallets*): the warning, the export
 * of the keys and the clear of the keys. Keys of a format that the console cannot read show a report.
 * Simulated mode shows nothing.
 */
export const TestKeysPanel = (): React.JSX.Element | null => {
  const { testKeys } = useAtomValue(chainAtom);
  const [exported, setExported] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  if (testKeys === null) {
    return null;
  }

  return (
    <section
      data-testid="test-keys"
      aria-labelledby="test-keys-heading"
      className="flex flex-col gap-2 rounded-lg border border-dashed px-4 py-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setConfirming(false);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="test-keys-heading" className="text-sm font-semibold">
          Test keys
        </h2>
        {confirming ? (
          <p className="flex-auto text-sm text-foreground">
            <span aria-hidden="true">⚠ </span>Clear the 5 keys? The wallets and their TON and DGS are lost for this browser. Export the keys first to keep them.
          </p>
        ) : (
          <p className="flex-auto text-sm text-foreground">
            <span aria-hidden="true">⚠ </span>These keys are test keys. They must never hold real money.
          </p>
        )}
        <Button variant="outline" size="sm" disabled={testKeys.unreadable} onClick={() => setExported(testKeys.exportText())}>
          Export keys
        </Button>
        {confirming ? (
          <>
            <Button variant="outline" size="sm" onClick={testKeys.clear}>
              Clear the keys
            </Button>
            <Button variant="ghost" size="sm" autoFocus onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          // Keys that the console cannot read clear with no confirmation (demo.md *Wallets*).
          <Button variant="outline" size="sm" onClick={testKeys.unreadable ? testKeys.clear : () => setConfirming(true)}>
            Clear keys
          </Button>
        )}
      </div>
      {testKeys.unreadable ? (
        <p data-testid="test-keys-unreadable" className="text-sm text-foreground">
          The test keys in localStorage are unreadable. Clear the keys, and the console creates 5 new test player wallets.
        </p>
      ) : null}
      {exported === null ? null : (
        <textarea
          data-testid="test-keys-export"
          aria-label="Exported keys"
          readOnly
          value={exported}
          className="h-40 w-full resize-y rounded-md border bg-secondary p-2 font-mono text-xs"
        />
      )}
    </section>
  );
};
