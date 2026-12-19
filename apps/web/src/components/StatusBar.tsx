import { useAtomValue } from 'jotai';
import { useState } from 'react';
import type { ActionResult, TableView } from '@/chain/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { formatClock, formatTon } from '@/game/format';
import { lastTimeoutText, timeoutStateText } from '@/game/timeout-status';
import { chainAtom, snapshotAtom } from '@/state/atoms';

interface StatusBarProps {
  /** The raw address of the table of the page, or `null` on the lobby page. */
  readonly table: string | null;
}

const CHIP = 'rounded-md border-transparent bg-[#222226] text-muted-foreground';

const Label = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <span className="text-muted-foreground">{children}</span>
);

const Divider = (): React.JSX.Element => <Separator orientation="vertical" className="h-[18px]! bg-input" />;

const TimeoutStatus = ({ table }: { readonly table: TableView }): React.JSX.Element => {
  const { turn, lastTimeout } = table;

  return (
    <>
      <Divider />
      <Label>Timeout</Label>
      <Badge className={CHIP} data-testid="timeout-state">
        {timeoutStateText(turn)}
      </Badge>
      <Label>last</Label>
      <Badge
        className={`${CHIP} font-mono`}
        data-testid="last-timeout"
        data-round-id={lastTimeout === null ? '' : lastTimeout.roundId.toString()}
      >
        {lastTimeoutText(lastTimeout)}
      </Badge>
    </>
  );
};

/**
 * The status bar at the bottom of each page: the chain time, the maintainer status with its
 * faucet, and on a table page the two Timeout values (demo.md *Timeout status*).
 */
export const StatusBar = ({ table }: StatusBarProps): React.JSX.Element => {
  const { testControls } = useAtomValue(chainAtom);
  const { chainTime, timeOffset, maintainer, tables } = useAtomValue(snapshotAtom);
  const [faucetResult, setFaucetResult] = useState<ActionResult | null>(null);
  const tableView = table === null ? undefined : tables.find(({ address }) => address === table);
  const { address, ton, timeoutsSent, state } = maintainer;

  return (
    <footer
      data-testid="status-bar"
      className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card/95 px-8 py-2.5 text-[13px]"
    >
      <Label>Chain time</Label>
      <span className="font-mono" data-testid="chain-time">
        {formatClock(chainTime)}
      </span>
      <span className="font-mono text-xs text-muted-foreground">
        offset +<span data-testid="time-offset">{timeOffset}</span> s
      </span>
      {tableView === undefined ? null : <TimeoutStatus table={tableView} />}
      <div className="flex-auto" />
      <Divider />
      <Label>Maintainer</Label>
      <span className="max-w-40 truncate font-mono text-xs text-muted-foreground" title={address} data-testid="maintainer-address">
        {address}
      </span>
      <span className="font-mono">
        <span data-testid="maintainer-ton">{formatTon(ton, 3)}</span> TON
      </span>
      <Badge className={`${CHIP} ${state === 'ok' ? '' : 'text-foreground'}`}>
        {state === 'ok' ? null : <span aria-hidden="true">⚠</span>}
        <span data-testid="maintainer-state">{state}</span>
      </Badge>
      <span className="text-xs text-muted-foreground">
        <span className="font-mono" data-testid="maintainer-sent">
          {timeoutsSent}
        </span>{' '}
        Timeouts sent
      </span>
      {testControls === null ? null : (
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              testControls.faucetMaintainer().then(setFaucetResult, (error: unknown) => {
                console.error('The maintainer faucet failed: %o', error);
              });
            }}
          >
            Faucet +10 TON
          </Button>
          {faucetResult === null || faucetResult.ok ? null : (
            <span className="font-mono text-xs">
              ⚠ {faucetResult.exitCode} {faucetResult.name}
            </span>
          )}
        </>
      )}
    </footer>
  );
};
