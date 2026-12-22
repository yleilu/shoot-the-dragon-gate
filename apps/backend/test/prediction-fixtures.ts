import { RoundEnded, RoundStarted, SeatRemoved, UpkeepState } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { expect } from 'vitest';
import type { Address, Cell } from '@ton/core';
import type { PredictionField } from '@stdg/backend-api';

/**
 * Checks that a prediction field holds no draw value (intent 6): each turn has null gate1, gate2 and deadline, and the round id is the confirmed round id.
 *
 * @param prediction - The prediction field of a state message.
 * @param confirmedRoundId - The round id of the confirmed copy.
 */
export const expectNoDrawValues = (prediction: PredictionField, confirmedRoundId: string): void => {
  expect(prediction.table.roundId).toBe(confirmedRoundId);
  const { turn } = prediction.table;
  if (turn !== null) {
    expect(turn.gate1).toBeNull();
    expect(turn.gate2).toBeNull();
    expect(turn.deadline).toBeNull();
  }
};

/**
 * The event cells of a Timeout, a Pass or a Leave of `player` that starts the turn of `next`, as the contract sends them.
 *
 * @param input - The round id, the player and the outcome of the round end, the reason of a seat removal (a `SeatRemovedReason`), the next player (null when no turn starts) and the turn deadline of the next turn in Unix seconds (default 0: no deadline).
 * @returns The cells, in the order of the contract: the round end, the seat removal, the upkeep state with no turn, then the turn start of the next player.
 */
export const turnPassEvents = (input: {
  readonly roundId: bigint;
  readonly player: Address;
  readonly outcome: bigint;
  readonly removed?: bigint;
  readonly next: Address | null;
  readonly nextDeadlineS?: number;
}): Cell[] => {
  const { roundId, player, outcome, removed, next, nextDeadlineS = 0 } = input;
  const ended = RoundEnded.create({ roundId, player, outcome, hitCard: null, choice: null, bet: 0n, amount: 0n });
  const noTurn = UpkeepState.create({ roundId, playerOnTurn: null, turnDeadline: 0n });
  const turnStart =
    next === null
      ? []
      : [
          RoundStarted.toCell(RoundStarted.create({ roundId: roundId + 1n, player: next, gate1: 3n, gate2: 11n })),
          UpkeepState.toCell(UpkeepState.create({ roundId: roundId + 1n, playerOnTurn: next, turnDeadline: BigInt(nextDeadlineS) }))
        ];

  return [
    RoundEnded.toCell(ended),
    ...(removed === undefined ? [] : [SeatRemoved.toCell(SeatRemoved.create({ player, reason: removed }))]),
    UpkeepState.toCell(noTurn),
    ...turnStart
  ];
};
