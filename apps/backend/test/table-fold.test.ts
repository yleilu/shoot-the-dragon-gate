// The first import: it sets `globalThis.window` before a TON library loads.
import '../src/window';
import {
  BalanceChanged,
  BalanceChangedReason,
  Outcome,
  PotChanged,
  PotEnded,
  RoundEnded,
  RoundStarted,
  SeatAdded,
  SeatRemoved,
  SeatRemovedReason,
  TableWalletSet,
  TurnSkipped,
  UpkeepState
} from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { describe, expect, test } from 'vitest';
import { EMPTY_COPY, foldTransactions, tableStateOf, tableTransactionOf } from '../src/table-fold';
import { addressOf } from './sockets';
import type { TableCopy, TableEvent, TableTransaction } from '../src/table-fold';

const ALICE = addressOf(0xa1);
const BOB = addressOf(0xb0);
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
      hash: 'h',
      lt: 8n,
      nowMs: 0,
      inMessageHash: null,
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
});
