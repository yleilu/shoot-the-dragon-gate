import type { Address } from '@ton/core';
import type { SandboxContract } from '@ton/sandbox';
import { gameTable } from '@stdg/contracts-ts';
import type { TestGameTable } from '@stdg/contracts-ts';
import { afterDraw } from '../../game/queue-copy';
import { applyRoundStarted, fullShoe, removeCard } from '../../game/shoe-copy';
import { CLIENT_VERSION, majorMinor } from '../../version';
import type { Choice, HistoryEntry, Outcome, RoundEntry, SeatView, TableConfigView, TableView, TurnView } from '../types';
import type { TableEvent } from './events';

/** Player names by raw address. A table shows an address with no name as the raw address. */
export type PlayerNames = ReadonlyMap<string, string>;

/** The label and the kind of a table, which no getter gives. */
export interface TableIdentity {
  readonly label: string;
  readonly isTestTable: boolean;
}

const OUTCOMES: readonly Outcome[] = ['adjacent', 'win', 'lose', 'post', 'sameRank', 'pass', 'timeout', 'leave'];
const LOSSES: ReadonlySet<Outcome> = new Set<Outcome>(['lose', 'post', 'sameRank', 'timeout']);

const nameOf = (names: PlayerNames, address: Address): string => {
  const raw = address.toRawString();

  return names.get(raw) ?? raw;
};

const outcomeOf = (outcome: bigint): Outcome => {
  const name = OUTCOMES[Number(outcome)];
  if (name === undefined) {
    throw new RangeError(`Unknown round outcome ${outcome}`);
  }

  return name;
};

const choiceOf = (choice: bigint | null): Choice | null => {
  if (choice === null) {
    return null;
  }

  return choice === gameTable.Choice.High ? 'high' : 'low';
};

// The signed change of the player balance: a win adds the amount, a loss removes it, the other
// outcomes move no money of the player.
const signedAmount = (outcome: Outcome, amount: bigint): bigint => {
  if (outcome === 'win') {
    return amount;
  }

  return LOSSES.has(outcome) ? -amount : 0n;
};

interface Fold {
  readonly view: TableView;
  readonly gates: ReadonlyMap<bigint, { readonly gate1: number; readonly gate2: number }>;
  readonly pot: bigint;
}

/** A card that the shoe copy removes also leaves the front of the queue copy (`demo.md` *Queue copy*). */
const drawCard = (view: TableView, value: number): TableView => ({
  ...view,
  shoeCopy: removeCard(view.shoeCopy, value),
  queueCopy: afterDraw(view.queueCopy),
  queueFiller: false,
});

const roundEntry = (
  fold: Fold,
  event: gameTable.RoundEnded,
  events: readonly TableEvent[],
  names: PlayerNames,
): RoundEntry => {
  const { view, gates } = fold;
  const { roundId, player, hitCard, choice, bet, amount } = event;
  const { turn } = view;
  const fromTurn = turn !== null && view.roundId === roundId ? { gate1: turn.gate1, gate2: turn.gate2 } : null;
  const roundGates = gates.get(roundId) ?? fromTurn;
  if (roundGates === null) {
    throw new Error(`RoundEnded ${roundId} has no RoundStarted and is not the round on turn`);
  }
  const outcome = outcomeOf(event.outcome);

  return {
    kind: 'round',
    seq: nextSeq(view),
    roundId,
    player: nameOf(names, player),
    ...roundGates,
    hitCard: hitCard === null ? null : Number(hitCard),
    choice: choiceOf(choice),
    bet,
    outcome,
    amount: signedAmount(outcome, amount),
    seatRemoved: events.some(
      (other) =>
        other.$ === 'SeatRemoved' && other.reason === gameTable.SeatRemovedReason.Timeout && other.player.equals(player),
    ),
  };
};

/** The `seq` of the next history entry of a view. */
const nextSeq = (view: TableView): number => view.history.length + 1;

const withEntry = (view: TableView, entry: HistoryEntry): TableView => ({ ...view, history: [entry, ...view.history] });

const withoutMark = (marks: ReadonlySet<string>, player: string): ReadonlySet<string> =>
  new Set([...marks].filter((marked) => marked !== player));

const REMOVAL_REASONS: ReadonlyMap<bigint, 'shortTurn' | 'timeout'> = new Map([
  [gameTable.SeatRemovedReason.ShortTurn, 'shortTurn'],
  [gameTable.SeatRemovedReason.Timeout, 'timeout'],
]);

const foldEvent = (fold: Fold, event: TableEvent, events: readonly TableEvent[], names: PlayerNames): Fold => {
  const { view } = fold;
  switch (event.$) {
    case 'RoundStarted': {
      const gate1 = Number(event.gate1);
      const gate2 = Number(event.gate2);
      if (view.config === null) {
        throw new Error(`RoundStarted ${event.roundId} on the table ${view.address}, which is not ready`);
      }
      const reshuffled = applyRoundStarted(view.shoeCopy, view.config.deckCount, gate1, gate2);

      return {
        ...fold,
        view: {
          ...view,
          shoeCopy: reshuffled,
          queueCopy: afterDraw(afterDraw(view.queueCopy)),
          queueFiller: false,
          skipMarks: withoutMark(view.skipMarks, nameOf(names, event.player)),
        },
        gates: new Map([...fold.gates, [event.roundId, { gate1, gate2 }]]),
      };
    }
    case 'RoundEnded': {
      const entry = roundEntry(fold, event, events, names);
      const drawn = event.hitCard === null ? view : drawCard(view, Number(event.hitCard));

      return { ...fold, view: { ...drawn, history: [entry, ...view.history] } };
    }
    case 'TurnSkipped': {
      const player = nameOf(names, event.player);
      const marked = { ...view, skipMarks: new Set([...withoutMark(view.skipMarks, player), player]) };

      return { ...fold, view: withEntry(marked, { kind: 'skip', seq: nextSeq(view), player }) };
    }
    case 'SeatRemoved': {
      const player = nameOf(names, event.player);
      const unmarked = { ...view, skipMarks: withoutMark(view.skipMarks, player) };
      const reason = REMOVAL_REASONS.get(event.reason);

      return {
        ...fold,
        view: reason === undefined ? unmarked : withEntry(unmarked, { kind: 'removal', seq: nextSeq(view), player, reason }),
      };
    }
    case 'PotChanged':
      return { ...fold, pot: event.pot, view: { ...view, lastPotChange: event.pot - fold.pot } };
    case 'PotEnded':
      return { ...fold, view: { ...view, potNumber: view.potNumber + 1 } };
    default:
      return fold;
  }
};

/**
 * Folds the events of one message into the event parts of a table view: the history, the skip marks,
 * the pot number, the last pot change, the shoe copy and the queue copy (`demo.md` *Round area*, *Shoe copy*, *Queue copy*).
 *
 * @param view - The table view before the message.
 * @param events - The events of the table in the message chain, in order.
 * @param names - The player names by raw address.
 */
export const foldEvents = (view: TableView, events: readonly TableEvent[], names: PlayerNames): TableView =>
  foldEventGroups(view, [events], names);

/**
 * Folds the events of several messages, in order, into the event parts of a table view. The gates
 * of a `RoundStarted` stay for the `RoundEnded` of a later message.
 *
 * @param view - The table view before the first message.
 * @param groups - The events of each message, in order.
 * @param names - The player names by raw address.
 * @param after - An optional change of the view after the events of the message `index`.
 */
export const foldEventGroups = (
  view: TableView,
  groups: readonly (readonly TableEvent[])[],
  names: PlayerNames,
  after?: (index: number, view: TableView) => TableView,
): TableView => foldEachGroup(view, groups, names, after).at(-1) ?? view;

/**
 * Folds the events of several messages, in order, as `foldEventGroups` does. Gives the view after
 * each message, so that a caller can tell which message made each history entry.
 *
 * @param view - The table view before the first message.
 * @param groups - The events of each message, in order.
 * @param names - The player names by raw address.
 * @param after - An optional change of the view after the events of the message `index`.
 */
export const foldEachGroup = (
  view: TableView,
  groups: readonly (readonly TableEvent[])[],
  names: PlayerNames,
  after?: (index: number, view: TableView) => TableView,
): readonly TableView[] =>
  groups
    .reduce<readonly Fold[]>((folds, events, index) => {
      const outer = folds.at(-1) ?? { view, gates: new Map(), pot: view.pot };
      const folded = events.reduce<Fold>((fold, event) => foldEvent(fold, event, events, names), outer);

      return [...folds, after === undefined ? folded : { ...folded, view: after(index, folded.view) }];
    }, [])
    .map((fold) => fold.view);

/** The config of a table, or `null` when `get_version()` gives 0.0.0: the table is not ready (`demo.md` *Table not ready*). */
const readConfig = async (table: SandboxContract<TestGameTable>): Promise<TableConfigView | null> => {
  const [major, minor, patch] = await table.getVersion();
  if (major === 0n && minor === 0n && patch === 0n) {
    return null;
  }
  const config = await table.getConfig();
  if (config === null) {
    throw new Error(`Table ${table.address.toRawString()} has the version ${major}.${minor}.${patch} and no config`);
  }

  return {
    blind: config.blind,
    turnTime: Number(config.turnTime),
    deckCount: Number(config.deckCount),
    minPlayers: Number(config.minPlayers),
    maxSeats: Number(config.maxSeats),
    version: `${major}.${minor}.${patch}`,
  };
};

const readSeats = async (table: SandboxContract<TestGameTable>, names: PlayerNames): Promise<SeatView[]> => {
  const seats = await table.getSeats();

  return seats
    .keys()
    .sort((left, right) => (left < right ? -1 : 1))
    .flatMap((key) => {
      const seat = seats.get(key);
      if (seat === undefined) {
        return [];
      }

      return [
        {
          seatKey: Number(key),
          player: nameOf(names, seat.player),
          paid: seat.paid,
          pendingSkip: seat.pendingSkip,
          timeoutCount: Number(seat.timeoutCount),
        },
      ];
    });
};

const readBalances = async (table: SandboxContract<TestGameTable>): Promise<Map<string, bigint>> => {
  const balances = await table.getBalances();

  return new Map(balances.keys().map((player) => [player.toRawString(), balances.get(player) ?? 0n]));
};

const readTurn = (turn: gameTable.TurnView | null, names: PlayerNames): TurnView | null =>
  turn === null
    ? null
    : {
        seatKey: Number(turn.seatKey),
        player: nameOf(names, turn.player),
        gate1: Number(turn.gate1),
        gate2: Number(turn.gate2),
        deadline: Number(turn.deadline),
      };

/**
 * Reads the getter parts of a table view after a job: the config, the version check, the seats, the
 * balances, the pot, the round and `cardsLeft`. The event parts stay as `view` holds them.
 *
 * @param table - The opened table contract.
 * @param view - The table view with the events of the job folded in.
 * @param names - The player names by raw address.
 */
export const readTableView = async (
  table: SandboxContract<TestGameTable>,
  view: TableView,
  names: PlayerNames,
): Promise<TableView> => {
  const config = await readConfig(table);
  const { pot } = await table.getLedger();
  const { roundId, turn } = await table.getRound();
  const { cardsLeft } = await table.getShoe();

  return {
    ...view,
    ready: config !== null,
    config,
    compatible: config === null || majorMinor(config.version) === majorMinor(CLIENT_VERSION),
    seats: await readSeats(table, names),
    balances: await readBalances(table),
    pot,
    roundId,
    turn: readTurn(turn, names),
    cardsLeft: Number(cardsLeft),
  };
};

/**
 * Reads the first table view of a table at its deploy: a full shoe copy, an empty queue copy, no
 * history and the first pot, which has the number 1.
 *
 * @param table - The opened table contract.
 * @param identity - The label and the kind of the table.
 * @param names - The player names by raw address.
 */
export const openTableView = async (
  table: SandboxContract<TestGameTable>,
  identity: TableIdentity,
  names: PlayerNames,
): Promise<TableView> => {
  const config = await readConfig(table);
  const start: TableView = {
    address: table.address.toRawString(),
    ...identity,
    read: 'ready',
    ready: false,
    config,
    compatible: false,
    seats: [],
    balances: new Map(),
    pot: 0n,
    potNumber: 1,
    lastPotChange: null,
    roundId: 0n,
    turn: null,
    prediction: null,
    rollbacks: [],
    history: [],
    skipMarks: new Set(),
    shoeCopy: config === null ? [] : fullShoe(config.deckCount),
    cardsLeft: 0,
    queueCopy: [],
    queueFiller: false,
    nextCardsResult: null,
    lastTimeout: null,
    timeoutFailing: null,
    readFailed: false,
    outOfDateVersion: null,
  };

  return readTableView(table, start, names);
};
