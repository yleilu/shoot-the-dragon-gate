import { OpenLog } from '@/components/OpenLog';
import { OpenTableForm } from '@/components/OpenTableForm';
import { PlayerWallets } from '@/components/PlayerWallets';
import { TablesList } from '@/components/TablesList';
import { TestKeysPanel } from '@/components/TestKeysPanel';

/**
 * The lobby page (demo.md *Page layout*): the tables with the open log, the open form, and the
 * player wallets with the test keys of testnet mode. The app frame adds the status bar.
 */
export const LobbyPage = (): React.JSX.Element => (
  <>
    <div className="flex flex-wrap items-stretch gap-5">
      <div className="flex min-w-[460px] flex-[3_1_0] flex-col gap-4 rounded-lg border bg-card px-6 py-5">
        <TablesList />
        <OpenLog />
      </div>
      <OpenTableForm />
    </div>
    <PlayerWallets />
    <TestKeysPanel />
  </>
);
