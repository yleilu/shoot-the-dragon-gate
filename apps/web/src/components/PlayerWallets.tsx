import { useAtomValue } from 'jotai';
import { useState } from 'react';
import type { ActionResult, PlayerView, TableView, TestControls } from '@/chain/types';
import { Button } from '@/components/ui/button';
import { WalletValue } from '@/components/WalletValue';
import { isOffline } from '@/game/channel';
import { formatDgsOrDash, formatTonOrDash } from '@/game/format';
import { chainAtom, snapshotAtom } from '@/state/atoms';

const seatsText = (player: string, tables: readonly TableView[]): string => {
  const seated = tables.filter(({ seats }) => seats.some((seat) => seat.player === player)).map(({ label }) => label);

  return seated.length === 0 ? 'no seat' : seated.join(' · ');
};

interface FaucetsProps {
  readonly player: string;
  readonly testControls: TestControls;
}

const Faucets = ({ player, testControls }: FaucetsProps): React.JSX.Element => {
  const [result, setResult] = useState<ActionResult | null>(null);
  const run = (faucet: (name: string) => Promise<ActionResult>): void => {
    faucet(player).then(setResult, (error: unknown) => {
      console.error('The faucet of %s failed: %o', player, error);
    });
  };

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">Faucet</span>
      <div className="grid grid-cols-2 overflow-hidden rounded-md border border-input bg-secondary">
        <Button variant="ghost" size="sm" className="rounded-none border-r border-input" onClick={() => run(testControls.faucetTon)}>
          +10 TON
        </Button>
        <Button variant="ghost" size="sm" className="rounded-none" onClick={() => run(testControls.faucetDgs)}>
          +100 DGS
        </Button>
      </div>
      {result === null || result.ok ? null : (
        <span className="font-mono text-xs">
          ⚠ {result.exitCode} {result.name}
        </span>
      )}
    </div>
  );
};

interface WalletRowProps {
  readonly player: PlayerView;
  readonly tables: readonly TableView[];
  readonly testControls: TestControls | null;
  /** True while the console channel is offline: the balances can be old. */
  readonly stale: boolean;
}

const WalletRow = ({ player, tables, testControls, stale }: WalletRowProps): React.JSX.Element => {
  const { name, address, ton, dgs } = player;

  return (
    <div data-testid={`wallet-row-${name}`} className="flex flex-wrap items-center gap-3.5 rounded-lg border bg-card px-4 py-2.5">
      <div
        aria-hidden="true"
        className="flex size-8 items-center justify-center rounded-full bg-[#d4d4d8] text-sm font-bold text-[#18181b]"
      >
        {name.slice(0, 1)}
      </div>
      <div className="flex min-w-[120px] flex-col">
        <span className="text-sm font-semibold">{name}</span>
        <span className="max-w-40 truncate font-mono text-xs text-muted-foreground" title={address}>
          {address}
        </span>
      </div>
      <span className="rounded-md bg-[#222226] px-2 py-0.5 text-xs text-muted-foreground">{seatsText(name, tables)}</span>
      <div className="flex-auto" />
      <div className="flex gap-4 font-mono text-[13px]">
        <span>
          <span className="text-muted-foreground">TON</span>{' '}
          <WalletValue testId={`wallet-ton-${name}`} text={formatTonOrDash(ton, 2)} reading={ton === null} stale={stale} />
        </span>
        <span>
          <span className="text-muted-foreground">wallet</span>{' '}
          <WalletValue testId={`wallet-dgs-${name}`} text={formatDgsOrDash(dgs)} reading={dgs === null} stale={stale} />{' '}
          DGS
        </span>
      </div>
      {testControls === null ? null : <Faucets player={name} testControls={testControls} />}
    </div>
  );
};

/** The Player wallets area of the lobby page: the TON and the DGS of each player wallet, with the faucets. */
export const PlayerWallets = (): React.JSX.Element => {
  const { testControls, testKeys } = useAtomValue(chainAtom);
  const { players, tables, consoleChannel } = useAtomValue(snapshotAtom);

  return (
    <section aria-labelledby="wallets-heading" className="flex flex-col gap-2">
      <h2 id="wallets-heading" className="text-base font-semibold">
        Player wallets{' '}
        <span className="text-[13px] font-normal text-muted-foreground">
          custodial test wallets · {testKeys === null ? 'keys stay in this browser tab' : 'keys stay in the localStorage of this browser'}
        </span>
      </h2>
      {players.map((player) => (
        <WalletRow key={player.name} player={player} tables={tables} testControls={testControls} stale={isOffline(consoleChannel)} />
      ))}
    </section>
  );
};
