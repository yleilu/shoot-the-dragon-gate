import { atom, createStore } from 'jotai';
import type { Atom, PrimitiveAtom, Store, WritableAtom } from 'jotai';
import type { ChainConnection, ChainSnapshot, Choice } from '@/chain/types';
import { parseRoute, routeHash } from './route';
import type { Route } from './route';

const chainSlotAtom = atom<ChainConnection | null>(null);

/** The chain connection of the page. `createAppStore` sets it one time at the start. */
export const chainAtom: Atom<ChainConnection> = atom((get) => {
  const chain = get(chainSlotAtom);
  if (chain === null) {
    throw new Error('The app store has no chain connection');
  }

  return chain;
});

const latestSnapshotAtom = atom<ChainSnapshot | null>(null);

// While a component reads the snapshot, this atom follows `subscribe` of the chain connection.
const followedSnapshotAtom = atom(
  (get) => get(latestSnapshotAtom) ?? get(chainAtom).snapshot(),
  (get, set) => {
    const chain = get(chainAtom);
    const unsubscribe = chain.subscribe((snapshot) => set(latestSnapshotAtom, snapshot));
    set(latestSnapshotAtom, chain.snapshot());

    return unsubscribe;
  },
);
followedSnapshotAtom.onMount = (follow) => follow();

/** The newest snapshot of the chain connection. */
export const snapshotAtom: Atom<ChainSnapshot> = atom((get) => get(followedSnapshotAtom));

const currentRouteAtom = atom<Route>({ page: 'lobby' });
currentRouteAtom.onMount = (setRoute) => {
  const follow = (): void => setRoute(parseRoute(window.location.hash));
  follow();
  window.addEventListener('hashchange', follow);

  return () => window.removeEventListener('hashchange', follow);
};

/** The page that `location.hash` names. A write sets `location.hash`. */
export const routeAtom: WritableAtom<Route, [Route], void> = atom(
  (get) => get(currentRouteAtom),
  (_get, set, route: Route) => {
    window.location.hash = routeHash(route);
    set(currentRouteAtom, route);
  },
);

/** The last round id that the tester acknowledged on the on-turn card, for each table address. */
export const ackAtom: PrimitiveAtom<ReadonlyMap<string, bigint>> = atom<ReadonlyMap<string, bigint>>(new Map());

/** The bet and the High or Low choice of the on-turn card of a table. */
export interface TurnInput {
  readonly bet: bigint;
  readonly choice: Choice;
}

const turnInputAtoms = new Map<string, WritableAtom<TurnInput, [TurnInput], void>>();

const createTurnInputAtom = (table: string): WritableAtom<TurnInput, [TurnInput], void> => {
  // `null` until the first write: the input then follows the blind of the table.
  const writtenAtom = atom<TurnInput | null>(null);

  return atom(
    (get) => {
      const written = get(writtenAtom);
      if (written !== null) {
        return written;
      }
      const view = get(snapshotAtom).tables.find(({ address }) => address === table);

      return { bet: view === undefined ? 0n : view.config.blind, choice: 'high' };
    },
    (_get, set, input: TurnInput) => set(writtenAtom, input),
  );
};

/**
 * The turn input of a table, one atom for each table address. It starts at the blind of the
 * table with the choice High. The Shoot of a player row sends it.
 *
 * @param table - The raw address of the table.
 * @returns The same atom for each call with the same address.
 */
export const turnInputAtom = (table: string): WritableAtom<TurnInput, [TurnInput], void> => {
  const known = turnInputAtoms.get(table);
  if (known !== undefined) {
    return known;
  }
  const created = createTurnInputAtom(table);
  turnInputAtoms.set(table, created);

  return created;
};

/** Creates the Jotai store of the page with its chain connection. */
export const createAppStore = (chain: ChainConnection): Store => {
  const store = createStore();
  store.set(chainSlotAtom, chain);

  return store;
};
