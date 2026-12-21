import { expect } from 'vitest';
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
