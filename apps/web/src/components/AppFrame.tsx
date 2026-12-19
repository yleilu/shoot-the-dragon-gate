import { useAtomValue } from 'jotai';
import type { ReactNode } from 'react';
import { StatusBar } from '@/components/StatusBar';
import { Badge } from '@/components/ui/badge';
import { routeHash } from '@/state/route';
import { routeAtom, snapshotAtom } from '@/state/atoms';
import { CLIENT_VERSION } from '@/version';

interface AppFrameProps {
  /** The page below the header. */
  readonly children?: ReactNode;
}

const CHIP = 'rounded-md border-transparent bg-[#222226] text-muted-foreground';

const MODE_LABEL = { simulated: 'simulated chain · offline', testnet: 'TON testnet' } as const;

const Breadcrumb = (): React.JSX.Element => {
  const route = useAtomValue(routeAtom);
  const { tables } = useAtomValue(snapshotAtom);

  if (route.page === 'lobby') {
    return (
      <nav aria-label="breadcrumb" className="text-sm text-muted-foreground">
        /{' '}
        <span aria-current="page" className="font-medium text-foreground">
          Lobby
        </span>
      </nav>
    );
  }
  const view = tables.find(({ address }) => address === route.table);

  return (
    <nav aria-label="breadcrumb" className="flex items-center gap-1.5 text-sm text-muted-foreground">
      /{' '}
      <a href={routeHash({ page: 'lobby' })} className="underline underline-offset-3 hover:text-foreground">
        Lobby
      </a>{' '}
      /{' '}
      <span aria-current="page" className="font-medium text-foreground">
        {view === undefined ? route.table : view.label}
      </span>
    </nav>
  );
};

/** The frame of each page: the header with the route, the page, and the status bar. */
export const AppFrame = ({ children }: AppFrameProps): React.JSX.Element => {
  const route = useAtomValue(routeAtom);
  const { mode } = useAtomValue(snapshotAtom);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b bg-card px-8 py-3">
        <h1 className="text-[17px] font-bold">Shoot the Dragon's Gate</h1>
        <Breadcrumb />
        <Badge className={CHIP}>{MODE_LABEL[mode]}</Badge>
        <Badge className={`${CHIP} font-mono`}>v{CLIENT_VERSION}</Badge>
      </header>
      <main className="mx-auto flex w-full max-w-[1360px] flex-auto flex-col gap-6 px-8 pt-6 pb-[calc(var(--status-bar-height)+2rem)]">{children}</main>
      <StatusBar table={route.page === 'table' ? route.table : null} />
    </div>
  );
};
