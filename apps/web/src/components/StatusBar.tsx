import { useAtomValue } from 'jotai';
import { useState } from 'react';
import type { ActionResult, ChannelState, TableView } from '@/chain/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StaleValue } from '@/components/StaleValue';
import { Separator } from '@/components/ui/separator';
import { isOffline } from '@/game/channel';
import { formatClock, formatTon, shortAddress } from '@/game/format';
import { lastTimeoutText, timeoutStateText } from '@/game/timeout-status';
import { chainAtom, snapshotAtom } from '@/state/atoms';

interface StatusBarProps {
  /** The raw address of the table of the page, or `null` on the lobby page. */
  readonly table: string | null;
}

const CHIP = 'rounded-md border-transparent bg-[#222226] text-muted-foreground';

const Label = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <span className="shrink-0 text-muted-foreground">{children}</span>
);

const Divider = ({ className = '' }: { readonly className?: string }): React.JSX.Element => (
  <Separator orientation="vertical" className={`h-[18px]! shrink-0 bg-input ${className}`} />
);

interface BoundedProps {
  readonly testId: string;
  /** The bound of the value, in `ch` of the mono font. */
  readonly width: number;
  readonly text: string;
  readonly className?: string;
  readonly roundId?: string;
  /**
   * False lets the box follow its text up to the bound, so a short text leaves room to the channel
   * items (rule 1). The default keeps the full bound as the box width.
   */
  readonly reserve?: boolean;
}

/**
 * A value of the bar with room for its bound (demo.md *Status bar*, rule 2). A value above the
 * bound shortens to fit, and its hint shows the full value (rule 4).
 */
const Bounded = ({ testId, width, text, className = '', roundId, reserve = true }: BoundedProps): React.JSX.Element => (
  <span
    data-testid={testId}
    data-round-id={roundId}
    title={text}
    style={reserve ? { width: `${width}ch` } : { maxWidth: `${width}ch` }}
    className={`inline-block shrink-0 truncate align-bottom font-mono ${className}`}
  >
    {text}
  </span>
);

// The bounds of the values, in characters (demo.md *Status bar*, rule 2).
const TIMEOUT_DUE_WIDTH = 'Timeout due at 00:00:00'.length;
const LAST_TIMEOUT_WIDTH = 'confirmed · round 9999'.length;
const TON_WIDTH = '9999.999'.length;
const COUNT_WIDTH = 3;
const EXIT_CODE_WIDTH = 5;

const TABLE_CHANNEL_WIDTH = '⚠ table offline · last update 00:00:00'.length;
const CONSOLE_CHANNEL_WIDTH = '⚠ backend offline · last update 00:00:00'.length;

/** The text of a channel item (demo.md *Status bar*, **Table channel item** and **Console channel item**). */
const channelText = (name: string, live: string, { live: open, lastUpdate }: ChannelState): string =>
  open ? live : `⚠ ${name} offline · ${lastUpdate === null ? 'no update yet' : `last update ${formatClock(lastUpdate)}`}`;

interface ChannelItemProps {
  readonly testId: string;
  /** The bound of the text, in `ch` of the mono font (rule 2). */
  readonly width: number;
  readonly text: string;
  readonly offline: boolean;
}

const ChannelItem = ({ testId, width, text, offline }: ChannelItemProps): React.JSX.Element => (
  <span
    data-testid={testId}
    title={text}
    style={{ maxWidth: `${width}ch` }}
    className={`min-w-0 truncate font-mono text-xs ${offline ? 'text-foreground' : 'text-muted-foreground'}`}
  >
    {text}
  </span>
);

const TimeoutStatus = ({ table, stale }: { readonly table: TableView; readonly stale: boolean }): React.JSX.Element => {
  const { turn, lastTimeout } = table;

  return (
    <>
      <Divider />
      <Label>Timeout</Label>
      <Badge className={`${CHIP} shrink-0`}>
        <StaleValue stale={stale}>
          <Bounded testId="timeout-state" width={TIMEOUT_DUE_WIDTH} text={timeoutStateText(turn)} reserve={false} />
        </StaleValue>
      </Badge>
      <Label>last</Label>
      <Badge className={`${CHIP} shrink-0`}>
        <StaleValue stale={stale}>
          <Bounded
            testId="last-timeout"
            width={LAST_TIMEOUT_WIDTH}
            reserve={false}
            text={lastTimeoutText(lastTimeout)}
            roundId={lastTimeout === null ? '' : lastTimeout.roundId.toString()}
          />
        </StaleValue>
      </Badge>
    </>
  );
};

/**
 * The status bar at the bottom of each page: the chain name of the local demo, the chain time, the maintainer status with its
 * faucet, and on a table page the two Timeout values (demo.md *Timeout status*) and the state
 * Timeout failing of the table (demo.md *Maintainer status*). The bar is one
 * line high (demo.md *Status bar*): its height is `--status-bar-height`, and no item wraps.
 */
export const StatusBar = ({ table }: StatusBarProps): React.JSX.Element => {
  const { testControls, chainName } = useAtomValue(chainAtom);
  const { chainTime, timeOffset, maintainer, tables, consoleChannel, tableChannels } = useAtomValue(snapshotAtom);
  const [faucetResult, setFaucetResult] = useState<ActionResult | null>(null);
  const tableView = table === null ? undefined : tables.find(({ address }) => address === table);
  const { address, ton, timeoutsSent, state } = maintainer;
  const tableChannel = table === null ? undefined : tableChannels.get(table);
  // On a table page, the state Timeout failing of the table takes the place of each other state (demo.md *Maintainer status*).
  const failing = tableView === undefined ? null : tableView.timeoutFailing;
  const consoleStale = isOffline(consoleChannel);
  // The states ok and connecting are neutral. Each other state shows the mark ⚠.
  const warning = failing !== null || (state !== 'ok' && state !== 'connecting');

  return (
    <footer
      data-testid="status-bar"
      className="sticky bottom-0 z-20 flex h-(--status-bar-height) flex-nowrap items-center gap-x-2 overflow-hidden border-t bg-card/95 px-3 text-[13px] whitespace-nowrap"
    >
      {chainName === null ? null : (
        <>
          <Label>Chain</Label>
          <span className="shrink-0 font-mono" data-testid="chain-name">
            {chainName}
          </span>
          <Divider />
        </>
      )}
      <Label>Chain time</Label>
      <span className="shrink-0 font-mono" data-testid="chain-time">
        {formatClock(chainTime)}
      </span>
      <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={`offset +${timeOffset} s`}>
        offset +<span data-testid="time-offset">{timeOffset}</span> s
      </span>
      {tableView === undefined ? null : <TimeoutStatus table={tableView} stale={isOffline(tableChannel)} />}
      {consoleChannel === null ? null : (
        <ChannelItem
          testId="console-channel"
          width={CONSOLE_CHANNEL_WIDTH}
          text={channelText('backend', 'backend live', consoleChannel)}
          offline={!consoleChannel.live}
        />
      )}
      {tableView === undefined || tableChannel === undefined ? null : (
        <ChannelItem
          testId="table-channel"
          width={TABLE_CHANNEL_WIDTH}
          text={channelText('table', 'table live', tableChannel)}
          offline={!tableChannel.live}
        />
      )}
      {/* The margin moves the maintainer status to the end of the bar, with no gap for a spacer. */}
      <Divider className="ml-auto" />
      <Label>Maintainer</Label>
      <span className="shrink-0 font-mono text-xs text-muted-foreground" title={address} data-testid="maintainer-address">
        {shortAddress(address)}
      </span>
      <span className="shrink-0 font-mono">
        <StaleValue stale={consoleStale}>
          <Bounded testId="maintainer-ton" width={TON_WIDTH} text={formatTon(ton, 3)} className="text-right" /> TON
        </StaleValue>
      </span>
      <Badge className={`${CHIP} shrink-0 ${warning ? 'text-foreground' : ''}`}>
        {warning ? <span aria-hidden="true">⚠</span> : null}
        {failing === null ? (
          <span data-testid="maintainer-state">{state}</span>
        ) : (
          <>
            <StaleValue stale={isOffline(tableChannel)}>
              <span data-testid="maintainer-state">Timeout failing</span>
              <Bounded testId="maintainer-exit-code" width={EXIT_CODE_WIDTH} text={String(failing.exitCode)} />
            </StaleValue>
          </>
        )}
      </Badge>
      <span className="shrink-0 text-xs text-muted-foreground">
        <StaleValue stale={consoleStale}>
          <Bounded testId="maintainer-sent" width={COUNT_WIDTH} text={String(timeoutsSent)} className="text-right" /> Timeouts
          sent
        </StaleValue>
      </span>
      {testControls === null ? null : (
        <>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              testControls.faucetMaintainer().then(setFaucetResult, (error: unknown) => {
                console.error('The maintainer faucet failed: %o', error);
              });
            }}
          >
            Faucet +10 TON
          </Button>
          {faucetResult === null || faucetResult.ok ? null : (
            <span className="min-w-0 truncate font-mono text-xs" title={`${faucetResult.exitCode} ${faucetResult.name}`}>
              ⚠ {faucetResult.exitCode} {faucetResult.name}
            </span>
          )}
        </>
      )}
    </footer>
  );
};
