import { atom, createStore } from 'jotai';
import type { Atom, PrimitiveAtom, Store, WritableAtom } from 'jotai';
import type { ChainConnection, ChainSnapshot, Choice, RollbackView, TableParamsInput, TableView } from '@/chain/types';
import { defaultSide } from '@/game/bet';
import { rankOf } from '@/game/cards';
import type { Reaction, TableActionInput } from '@/game/reactions';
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

/**
 * The `seq` of the last history entry that the tester acknowledged on the on-turn card, for each
 * table address. On the first view of a table, the table page sets it to the newest entry, so that
 * the waiting screens of older entries do not show (`pendingNotice`).
 */
export const ackAtom: PrimitiveAtom<ReadonlyMap<string, number>> = atom<ReadonlyMap<string, number>>(new Map());

/**
 * The round ids of the predicted Timeouts that the tester acknowledged on the on-turn card, for each
 * table address. The confirmed Timeout of such a round shows no second "Timed out" screen (demo.md
 * *Predictions*, **Predicted Timeout**).
 */
export const predictedAckAtom: PrimitiveAtom<ReadonlyMap<string, ReadonlySet<bigint>>> = atom<ReadonlyMap<string, ReadonlySet<bigint>>>(new Map());

const roundAckAtom = (change: (rounds: ReadonlySet<bigint>, roundId: bigint) => ReadonlySet<bigint>): WritableAtom<null, [table: string, roundId: bigint], void> =>
  atom(null, (_get, set, table: string, roundId: bigint) => {
    set(predictedAckAtom, (acks) => new Map([...acks, [table, change(acks.get(table) ?? new Set(), roundId)]]));
  });

/** Acknowledges the predicted Timeout of a round of a table. */
export const ackRoundAtom = roundAckAtom((rounds, roundId) => new Set([...rounds, roundId]));

/** Removes the acknowledgment of a round of a table, at a rollback of its predicted Timeout. */
export const unackRoundAtom = roundAckAtom((rounds, roundId) => new Set([...rounds].filter((round) => round !== roundId)));

/** The highest `order` of the rollbacks that `rollbackAcksAtom` handled, for each table address. */
const handledRollbackAtom: PrimitiveAtom<ReadonlyMap<string, number>> = atom<ReadonlyMap<string, number>>(new Map());

/**
 * Handles each new rollback of a table one time: a rollback of a predicted Timeout cancels the acknowledgment of its round
 * (demo.md *Predictions*, **Predicted Timeout**). A rollback of the first state message cancels nothing. A rollback that
 * this atom handled before cancels nothing, so a later acknowledgment of the same round stays.
 */
export const rollbackAcksAtom: WritableAtom<null, [table: string, rollbacks: readonly RollbackView[]], void> = atom(
  null,
  (get, set, table: string, rollbacks: readonly RollbackView[]) => {
    const handled = get(handledRollbackAtom).get(table) ?? 0;
    const added = rollbacks.filter(({ order }) => order > handled);
    if (added.length === 0) {
      return;
    }
    added.filter(({ kind, initial }) => kind === 'timeout' && !initial).forEach(({ roundId }) => set(unackRoundAtom, table, roundId));
    set(handledRollbackAtom, (previous) => new Map([...previous, [table, Math.max(...added.map(({ order }) => order))]]));
  },
);

/**
 * The `order` of the last rollback that the tester dismissed on the rollback line, for each table
 * address. A rollback with a higher `order` shows the line again (demo.md *Predictions*, **Rollback line**).
 */
export const dismissedRollbackAtom: PrimitiveAtom<ReadonlyMap<string, number>> = atom<ReadonlyMap<string, number>>(new Map());

/** The field values of the Open a table form. An empty `opener` means the first player. */
export interface OpenFormValues {
  readonly opener: string;
  readonly blindText: string;
  readonly turnTime: number;
  readonly counts: { readonly deckCount: number; readonly minPlayers: number; readonly maxSeats: number };
}

/**
 * The field values of the Open a table form. They live in the store, so that they stay when the
 * tester leaves the lobby page and comes back (demo.md *Open a table form*).
 */
export const openFormAtom: PrimitiveAtom<OpenFormValues> = atom<OpenFormValues>({
  opener: '',
  blindText: '1',
  turnTime: 30,
  counts: { deckCount: 1, minPlayers: 2, maxSeats: 6 },
});

/** The result line of the Open a table form: the reaction to the last open, and the query id of a sent open. */
export interface OpenResult {
  readonly reaction: Reaction;
  /** The field values of the open that the line shows, so that the tester can tell them from the current field values. */
  readonly params: OpenFormValues;
  /** The opener and the params of an open while it waits for its result. The open log shows it as a row with a spinner. */
  readonly waiting?: { readonly opener: string; readonly params: TableParamsInput };
  /** The query id of the sent open, or `null` for a console refusal and while it waits. */
  readonly queryId: bigint | null;
  /** The text before the code of a refusal that came in a message of the lobby: `TableOpenRefused ·`. */
  readonly lead?: string;
}

/**
 * The result of the last open of the Open a table form, or `null` before the first open. It lives
 * in the store, so that it stays when the tester visits a table page (demo.md *Reactions*).
 */
export const openResultAtom: PrimitiveAtom<OpenResult | null> = atom<OpenResult | null>(null);

const pendingKeysAtom = atom<ReadonlySet<string>>(new Set<string>());

/**
 * The key of each control whose action is pending, from the press to the result of its action
 * (demo.md *Reactions*, **Pending actions**). `pendingKey` gives the key of a control.
 */
export const pendingAtom: Atom<ReadonlySet<string>> = atom((get) => get(pendingKeysAtom));

/**
 * The key of a control for `pendingAtom`: the parts that name the control, for example the place of
 * the control, the table, the player and the action.
 *
 * @param parts - The parts of the name of the control.
 */
export const pendingKey = (...parts: readonly string[]): string => parts.join('|');

/** Marks the control `key` as pending until `result` settles, with a value or with an error. */
export const trackPendingAtom: WritableAtom<null, [key: string, result: Promise<unknown>], void> = atom(
  null,
  (_get, set, key: string, result: Promise<unknown>) => {
    set(pendingKeysAtom, (keys) => new Set([...keys, key]));
    const done = (): void => set(pendingKeysAtom, (keys) => new Set([...keys].filter((pending) => pending !== key)));
    result.then(done, done);
  },
);

/** The reaction to the last press of a player row or an on-turn card, with the action and the number of that press. */
export interface PressedReaction {
  readonly input: TableActionInput;
  readonly reaction: Reaction;
  readonly press: number;
}

const pressCountAtom = atom(0);
const reactionsAtom = atom<ReadonlyMap<string, PressedReaction>>(new Map<string, PressedReaction>());

/**
 * The reaction of each player row and each on-turn card, by the key of `pendingKey`. It lives in the
 * store, so that it stays when the tester visits another page, and a later result still shows.
 */
export const actionReactionsAtom: Atom<ReadonlyMap<string, PressedReaction>> = atom((get) => get(reactionsAtom));

/**
 * The key of the reaction of an on-turn card action: the table, the round of the screen and the
 * player of the action (demo.md *Reactions*). A press of the card of another player or of another
 * screen gets another key, so it replaces no reaction.
 *
 * @param table - The raw address of the table.
 * @param roundId - The round id of the screen of the card.
 * @param player - The player of the action.
 */
export const cardKey = (table: string, roundId: bigint, player: string): string => pendingKey('card', table, roundId.toString(), player);

/**
 * The card reactions of `player` at `table` for the result area of the row of that player: the one
 * of the last card action of the player at the table, in any round. The reaction stays until the
 * next Pass or Shoot of the card from the same player at the same table (demo.md *Reactions*). The
 * row shows nothing while the card shows that reaction on its turn screen.
 *
 * @param reactions - The reactions of `actionReactionsAtom`.
 * @param table - The raw address of the table.
 * @param player - The player of the actions.
 * @param shownKey - The key of the turn screen that the card shows, or `null` when it shows no turn screen.
 */
export const cardReactionsOf = (
  reactions: ReadonlyMap<string, PressedReaction>,
  table: string,
  player: string,
  shownKey: string | null,
): readonly PressedReaction[] => {
  const prefix = pendingKey('card', table, '');
  const latest = [...reactions]
    .filter(([key, pressed]) => key.startsWith(prefix) && pressed.input.player === player)
    .reduce<readonly [string, PressedReaction] | null>((last, entry) => (last === null || entry[1].press > last[1].press ? entry : last), null);

  return latest === null || latest[0] === shownKey ? [] : [latest[1]];
};

/** Records a press of the control group `key` with its first reaction. Gives the number of the press. */
export const pressAtom: WritableAtom<null, [key: string, input: TableActionInput, reaction: Reaction], number> = atom(
  null,
  (get, set, key: string, input: TableActionInput, reaction: Reaction) => {
    const press = get(pressCountAtom) + 1;
    set(pressCountAtom, press);
    set(reactionsAtom, (reactions) => new Map([...reactions, [key, { input, reaction, press }]]));

    return press;
  },
);

/**
 * Records the result of the press `press` of the control group `key`. The reaction stays until the
 * next action of the same row or card (demo.md *Reactions*), so a result of an older press writes nothing.
 */
export const pressResultAtom: WritableAtom<null, [key: string, press: number, reaction: Reaction], void> = atom(
  null,
  (get, set, key: string, press: number, reaction: Reaction) => {
    const current = get(reactionsAtom).get(key);
    if (current !== undefined && current.press === press) {
      set(reactionsAtom, (reactions) => new Map([...reactions, [key, { ...current, reaction }]]));
    }
  },
);

/** The bet and the High or Low choice of the on-turn card of a table. */
export interface TurnInput {
  readonly bet: bigint;
  readonly choice: Choice;
}

const turnInputAtoms = new Map<string, WritableAtom<TurnInput, [TurnInput], void>>();

interface WrittenInput {
  readonly roundId: bigint;
  readonly input: TurnInput;
}

// The input at the start of a round: one blind, and the side with more cards in the shoe copy.
const startInput = (view: TableView): TurnInput => {
  const { config, turn, shoeCopy } = view;
  if (config === null) {
    return { bet: 0n, choice: 'high' };
  }

  return { bet: config.blind, choice: turn === null ? 'high' : defaultSide(rankOf(turn.gate1), shoeCopy) };
};

const createTurnInputAtom = (table: string): WritableAtom<TurnInput, [TurnInput], void> => {
  // The last write, with the round id of that write. A new round id makes it stale.
  const writtenAtom = atom<WrittenInput | null>(null);
  const viewAtom = atom((get) => get(snapshotAtom).tables.find(({ address }) => address === table));

  return atom(
    (get) => {
      const view = get(viewAtom);
      if (view === undefined) {
        return { bet: 0n, choice: 'high' };
      }
      const written = get(writtenAtom);

      return written !== null && written.roundId === view.roundId ? written.input : startInput(view);
    },
    (get, set, input: TurnInput) => {
      const view = get(viewAtom);
      set(writtenAtom, view === undefined ? null : { roundId: view.roundId, input });
    },
  );
};

/**
 * The turn input of a table, one atom for each table address. At each new round id, it starts at
 * the blind of the table and at the default side of the shoe copy (demo.md *On-turn card*). The
 * on-turn card writes it, and the Shoot of the card sends it.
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
