import { useSyncExternalStore } from 'react';
import type { ChainConnection } from '@/chain/types';
import { formatDgs, formatTon } from '@/game/format';
import { CLIENT_VERSION } from '@/version';

interface AppProps {
  readonly chain: ChainConnection;
}

/** The root of the console. */
export const App = ({ chain }: AppProps): React.JSX.Element => {
  const { players, maintainer } = useSyncExternalStore(chain.subscribe, chain.snapshot);

  return (
    <main className="min-h-screen p-8">
      <h1 className="text-lg font-bold">Dragon's Gate console</h1>
      <p className="font-mono text-sm text-muted-foreground">v{CLIENT_VERSION}</p>
      {/* WIP not final: demo, tracked in M3 — plain player list and status bar until the app shell (Task 10) */}
      <div data-testid="status-bar" className="font-mono text-sm">
        maintainer <span data-testid="maintainer-address">{maintainer.address}</span>
      </div>
      <ul className="font-mono text-sm">
        {players.map(({ name, ton, dgs }) => (
          <li key={name}>
            {name} {formatTon(ton, 2)} TON {formatDgs(dgs)} DGS
          </li>
        ))}
      </ul>
      {/* WIP end: demo */}
    </main>
  );
};
