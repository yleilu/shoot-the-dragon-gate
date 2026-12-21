import { Address } from '@ton/core';
import type { Cell } from '@ton/core';
import type { TableEventMessage } from '@stdg/backend-api';
import { Choice, Outcome, RoundEnded, RoundStarted, SeatRemoved, SeatRemovedReason, TurnSkipped } from '../../../../../packages/contracts-ts/src/gen/GameTable.gen';

// The table events of the testnet tests, as the recent events of a state message. The unit tests and
// the browser tests share them. This file imports the generated wrappers directly: the index of the
// package imports JSON files, which the browser test runner cannot load.

const eventOf = (lt: number, cell: Cell, hash = `table-${lt}`): TableEventMessage => ({
  lt: lt.toString(),
  hash,
  body: cell.toBoc().toString('base64'),
});

/** The events of one round in which `player` shoots `bet` on the gates and wins `amount`, in two transactions. */
export const playedRound = (
  { lt, roundId, player, gate1, gate2, hitCard, bet }: { readonly lt: number; readonly roundId: number; readonly player: string; readonly gate1: number; readonly gate2: number; readonly hitCard: number; readonly bet: bigint },
): readonly TableEventMessage[] => {
  const address = Address.parse(player);

  return [
    eventOf(lt, RoundStarted.toCell(RoundStarted.create({ roundId: BigInt(roundId), player: address, gate1: BigInt(gate1), gate2: BigInt(gate2) }))),
    eventOf(
      lt + 1,
      RoundEnded.toCell(
        RoundEnded.create({
          roundId: BigInt(roundId),
          player: address,
          outcome: Outcome.Win,
          hitCard: BigInt(hitCard),
          choice: Choice.High,
          bet,
          amount: bet,
        }),
      ),
    ),
  ];
};

/** A `TurnSkipped` of `player` in the transaction `lt`. */
export const skippedTurn = (lt: number, player: string): TableEventMessage =>
  eventOf(lt, TurnSkipped.toCell(TurnSkipped.create({ player: Address.parse(player) })));

/** A `SeatRemoved` of `player` with the reason Timeout in the transaction `lt`. */
export const timeoutRemoval = (lt: number, player: string): TableEventMessage =>
  eventOf(lt, SeatRemoved.toCell(SeatRemoved.create({ player: Address.parse(player), reason: SeatRemovedReason.Timeout })));

/** A `SeatRemoved` of `player` with the reason ShortTurn in the transaction `lt`: a waiting screen of the on-turn card. */
export const shortTurnRemoval = (lt: number, player: string): TableEventMessage =>
  eventOf(lt, SeatRemoved.toCell(SeatRemoved.create({ player: Address.parse(player), reason: SeatRemovedReason.ShortTurn })));

/** A `RoundStarted` of `player` with the gates `gate1` and `gate2` in the transaction `lt`. */
export const startedRound = (
  { lt, roundId, player, gate1, gate2 }: { readonly lt: number; readonly roundId: number; readonly player: string; readonly gate1: number; readonly gate2: number },
): TableEventMessage =>
  eventOf(lt, RoundStarted.toCell(RoundStarted.create({ roundId: BigInt(roundId), player: Address.parse(player), gate1: BigInt(gate1), gate2: BigInt(gate2) })));

/** A `RoundEnded` with the outcome Timeout of `player` in the transaction `lt`. */
export const timedOutRound = (lt: number, roundId: number, player: string): TableEventMessage =>
  eventOf(
    lt,
    RoundEnded.toCell(
      RoundEnded.create({ roundId: BigInt(roundId), player: Address.parse(player), outcome: Outcome.Timeout, hitCard: null, choice: null, bet: 0n, amount: 0n }),
    ),
  );
