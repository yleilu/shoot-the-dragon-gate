// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import {
  BalanceChanged,
  BalanceChangedReason,
  LedgerView,
  Outcome,
  PotChanged,
  PotEnded,
  RoundEnded,
  RoundStarted,
  RoundView,
  Seat,
  SeatAdded,
  SeatRemoved,
  SeatRemovedReason,
  TableWalletSet,
  TurnSkipped,
  UpkeepState
} from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { describe, expect, test } from 'vitest';
import {
  EMPTY_COPY,
  foldTransactions,
  storedCopyOf,
  tableCopyOf,
  tableStateOf,
  tableTransactionOf,
  withBalance,
  withPot,
  withPotEnded,
  withRoundEnded,
  withSeatAdded,
  withSeatRemoved,
  withTurnSkipped,
  withTurnStarted
} from '../src/table-fold';
import { addressOf } from './sockets';
import type { TableCopy, TableEvent, TableTransaction } from '../src/table-fold';

const ALICE = addressOf(0xa1);
const BOB = addressOf(0xb0);
const CAROL = addressOf(0xc0);
const BLIND = 100n;
const DEADLINE_S = 4_102_444_860;

const transactionAt = (lt: bigint, ...events: TableEvent[]): TableTransaction => ({ lt, events });

const seatAdded = (player = ALICE, seatKey = 1n): SeatAdded => SeatAdded.create({ player, seatKey });

const roundStarted = (roundId: bigint, player = ALICE): RoundStarted =>
  RoundStarted.create({ roundId, player, gate1: 3n, gate2: 11n });

const upkeep = (roundId: bigint, playerOnTurn: typeof ALICE | null): UpkeepState =>
  UpkeepState.create({ roundId, playerOnTurn, turnDeadline: playerOnTurn === null ? 0n : BigInt(DEADLINE_S) });

const roundEnded = (roundId: bigint, outcome: bigint, player = ALICE): RoundEnded =>
  RoundEnded.create({ roundId, player, outcome, hitCard: null, choice: null, bet: 0n, amount: 0n });

const balanceOf = (player: typeof ALICE, balance: bigint): BalanceChanged =>
  BalanceChanged.create({ player, balance, reason: BalanceChangedReason.Deposit });

// Two seats, and the turn of Alice in round 1 after her blind.
const turnOfAlice = (): TableCopy =>
  foldTransactions(EMPTY_COPY, [
    transactionAt(1n, seatAdded(), seatAdded(BOB, 2n), balanceOf(ALICE, 900n), PotChanged.create({ pot: 100n })),
    transactionAt(2n, roundStarted(1n), upkeep(1n, ALICE))
  ]);

const seatOf = (copy: TableCopy, player: typeof ALICE) => copy.seats.find((seat) => seat.player === player.toRawString());

describe('table fold', () => {
  test('architecture#4 the table object applies one transaction one time and its last applied lt does not decrease', () => {
    const deposit = transactionAt(5n, PotChanged.create({ pot: 10n }), balanceOf(ALICE, 7n));
    const once = foldTransactions(EMPTY_COPY, [deposit]);
    const twice = foldTransactions(once, [deposit]);
    const older = foldTransactions(twice, [transactionAt(3n, PotChanged.create({ pot: 99n }))]);

    expect(twice).toEqual(once);
    expect(older).toEqual(once);
    expect(older.lastLt).toBe(5n);
  });

  test('architecture#4 the fold applies the transactions in lt order', () => {
    const copy = foldTransactions(EMPTY_COPY, [
      transactionAt(9n, PotChanged.create({ pot: 30n })),
      transactionAt(4n, PotChanged.create({ pot: 20n }))
    ]);

    expect({ pot: copy.pot, lastLt: copy.lastLt }).toEqual({ pot: 30n, lastLt: 9n });
  });

  test('architecture#4 a round start and the upkeep event give the turn, and the player on turn becomes a paid player', () => {
    const copy = turnOfAlice();

    expect(tableStateOf(copy)).toEqual({
      seats: [
        { seatKey: 1, player: ALICE.toRawString(), paid: true, pendingSkip: false, timeoutCount: 0 },
        { seatKey: 2, player: BOB.toRawString(), paid: false, pendingSkip: false, timeoutCount: 0 }
      ],
      balances: [{ player: ALICE.toRawString(), balance: '900' }],
      pot: '100',
      roundId: '1',
      turn: { seatKey: 1, player: ALICE.toRawString(), gate1: 3, gate2: 11, deadline: DEADLINE_S * 1000 }
    });
    expect(copy.turnDeadlineMs).toBe(DEADLINE_S * 1000);
  });

  test('architecture#4 a Timeout adds 1 to the timeout count, and a Pass of the player sets it to 0', () => {
    const afterTimeout = foldTransactions(turnOfAlice(), [transactionAt(3n, roundEnded(1n, Outcome.Timeout), upkeep(1n, null))]);
    const afterPass = foldTransactions(afterTimeout, [
      transactionAt(4n, roundStarted(2n), upkeep(2n, ALICE)),
      transactionAt(5n, roundEnded(2n, Outcome.Pass), upkeep(2n, null))
    ]);

    expect(seatOf(afterTimeout, ALICE)).toMatchObject({ timeoutCount: 1 });
    expect({ turn: tableStateOf(afterTimeout).turn, deadline: afterTimeout.turnDeadlineMs }).toEqual({ turn: null, deadline: null });
    expect(seatOf(afterPass, ALICE)).toMatchObject({ timeoutCount: 0 });
  });

  test('architecture#4 a skip marks a pending skip, a pot end clears each paid player, and a seat removal removes the seat', () => {
    const copy = foldTransactions(turnOfAlice(), [
      transactionAt(3n, roundEnded(1n, Outcome.Adjacent), PotEnded.create({ pot: 0n }), TurnSkipped.create({ player: BOB })),
      transactionAt(4n, SeatRemoved.create({ player: ALICE, reason: SeatRemovedReason.Leave }), balanceOf(BOB, 0n))
    ]);

    expect(copy.seats).toEqual([
      { seatKey: 2, player: BOB.toRawString(), paid: false, pendingSkip: true, timeoutCount: 0 }
    ]);
    expect(tableStateOf(copy).balances).toEqual([{ player: ALICE.toRawString(), balance: '900' }]);
  });

  test('architecture#4 a balance of 0 removes the balance entry, as the balance map of the table does', () => {
    const copy = foldTransactions(turnOfAlice(), [transactionAt(3n, balanceOf(ALICE, 0n))]);

    expect(tableStateOf(copy).balances).toEqual([]);
  });

  test('architecture#4 the fold reads each event of a transaction from its BOC and skips an event that changes no value of the copy', () => {
    const bocOf = (cell: { toBoc: () => Buffer }): string => cell.toBoc().toString('base64');
    const transaction = tableTransactionOf({
      lt: 8n,
      events: [
        bocOf(TableWalletSet.toCell(TableWalletSet.create({ wallet: BOB }))),
        bocOf(PotChanged.toCell(PotChanged.create({ pot: 55n }))),
        bocOf(SeatAdded.toCell(seatAdded()))
      ]
    });

    // An address read from a cell is not deeply equal to a new one, so the check folds the events.
    expect({ lt: transaction.lt, kinds: transaction.events.map(({ $ }) => $) }).toEqual({ lt: 8n, kinds: ['PotChanged', 'SeatAdded'] });
    expect(foldTransactions(EMPTY_COPY, [transaction])).toEqual(
      foldTransactions(EMPTY_COPY, [transactionAt(8n, PotChanged.create({ pot: 55n }), seatAdded())])
    );
  });

  describe('state changes', () => {
    const ALICE_RAW = ALICE.toRawString();
    const BOB_RAW = BOB.toRawString();
    // Alice (key 1, unpaid) is on turn, Bob (key 2) is paid and has a pending skip.
    const copy: TableCopy = {
      seats: [
        { seatKey: 1, player: ALICE_RAW, paid: false, pendingSkip: false, timeoutCount: 0 },
        { seatKey: 2, player: BOB_RAW, paid: true, pendingSkip: true, timeoutCount: 0 }
      ],
      balances: { [ALICE_RAW]: 5n * BLIND },
      pot: 2n * BLIND,
      roundId: 1n,
      playerOnTurn: ALICE_RAW,
      turnDeadlineMs: DEADLINE_S * 1000,
      gates: { gate1: 3, gate2: 11 },
      lastLt: 7n,
      nextSeatKey: 3
    };
    // Folds one transaction at the next lt and keeps the lastLt of the copy, as the state changes do.
    const foldOf = (from: TableCopy, event: TableEvent): TableCopy => ({
      ...foldTransactions(from, [transactionAt(from.lastLt + 1n, event)]),
      lastLt: from.lastLt
    });

    test('architecture#9 the exported state changes give the same copy as the events that the fold applies', () => {
      expect(withSeatRemoved(copy, ALICE_RAW)).toEqual(
        foldOf(copy, SeatRemoved.create({ player: ALICE, reason: SeatRemovedReason.Leave }))
      );
      expect(withPotEnded(copy)).toEqual(foldOf(copy, PotEnded.create({ pot: 0n })));
      expect(withPotEnded(copy).seats.find(({ player }) => player === BOB_RAW)?.paid).toBe(false);
      expect(withTurnSkipped(copy, ALICE_RAW)).toEqual(foldOf(copy, TurnSkipped.create({ player: ALICE })));
      expect(withTurnSkipped(copy, ALICE_RAW).seats[0].pendingSkip).toBe(true);
      expect(withTurnStarted(copy, BOB_RAW).seats[1]).toMatchObject({ paid: true, pendingSkip: false });
      expect(withTurnStarted(copy, ALICE_RAW).seats).toEqual(foldOf(copy, roundStarted(1n, ALICE)).seats);
      expect(withRoundEnded(copy, ALICE_RAW, Outcome.Timeout)).toEqual(foldOf(copy, roundEnded(1n, Outcome.Timeout)));
      expect(withRoundEnded(copy, ALICE_RAW, Outcome.Timeout).seats[0].timeoutCount).toBe(1);
      expect(withRoundEnded(copy, ALICE_RAW, Outcome.Timeout).gates).toBeNull();
      expect(withBalance(copy, ALICE_RAW, 0n).balances).not.toHaveProperty(ALICE_RAW);
      expect(withBalance(copy, ALICE_RAW, 4n * BLIND)).toEqual(foldOf(copy, balanceOf(ALICE, 4n * BLIND)));
      expect(withPot(copy, 3n * BLIND)).toEqual(foldOf(copy, PotChanged.create({ pot: 3n * BLIND })));
      expect(withSeatAdded(copy, 3, CAROL.toRawString())).toEqual(foldOf(copy, seatAdded(CAROL, 3n)));
    });

    test('architecture#10 a stored copy of an older backend gets the lower bound of its seats as its next seat key', () => {
      const { nextSeatKey: _, ...older } = copy;

      expect(storedCopyOf(older).nextSeatKey).toBe(3);
      expect(storedCopyOf(copy)).toEqual(copy);
    });

    test('architecture#10 a folded SeatAdded sets the next seat key to its seat key plus 1, and a copy from the getters takes the highest seat key or cursor plus 1', () => {
      const seat = Seat.create({ player: ALICE, paid: false, pendingSkip: false, timeoutCount: 0n });
      const gettersWith = (seatKeys: bigint[], cursor: bigint) => ({
        seats: seatKeys.map((key): [bigint, Seat] => [key, seat]),
        balances: [],
        ledger: LedgerView.create({ pot: 0n, acceptedTotal: 0n, withdrawnTotal: 0n }),
        round: RoundView.create({ roundId: 0n, turn: null, cursor })
      });

      expect(foldTransactions(EMPTY_COPY, [transactionAt(1n, seatAdded(ALICE, 4n))]).nextSeatKey).toBe(5);
      expect(tableCopyOf(gettersWith([2n, 3n], 7n), 1n).nextSeatKey).toBe(8);
      expect(tableCopyOf(gettersWith([2n, 9n], 7n), 1n).nextSeatKey).toBe(10);
    });
  });
});
