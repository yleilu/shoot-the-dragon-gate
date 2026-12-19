import { useAtomValue } from 'jotai';
import { AppFrame } from '@/components/AppFrame';
import { LobbyPage } from '@/pages/LobbyPage';
import { TablePage } from '@/pages/TablePage';
import { routeAtom } from '@/state/atoms';

/** The root of the console: the page of the route inside the app frame. */
export const App = (): React.JSX.Element => {
  const route = useAtomValue(routeAtom);

  return <AppFrame>{route.page === 'lobby' ? <LobbyPage /> : <TablePage key={route.table} table={route.table} />}</AppFrame>;
};
