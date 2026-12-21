import { predictedCopyOf, predictionFieldOf, removedMessageOf, removedOf, withRemoved } from './predictions';
import type { PredictionField, RemovedPredictionMessage } from '@stdg/backend-api';
import type { PendingJoin, PredictedEntry, RemovedEntry } from './predictions';
import type { TableRules } from './prediction-rules';
import type { TableCopy } from './table-fold';

/** The storage key of the predicted messages. */
export const PREDICTED_KEY = 'predicted';
/** The storage key of the pending Joins. */
export const JOINS_KEY = 'joins';
/** The storage key of the removed predictions. */
export const REMOVED_KEY = 'removed';

/**
 * The predicted messages, the pending Joins and the removed predictions of a table object, in its
 * storage (architecture.md, *Predictions*). Each method runs its reads and its puts with no other
 * await, so a second call of the table object never sees a half change.
 */
export class PredictionStore {
  private readonly storage: DurableObjectStorage;

  /** @param storage - The storage of the table object. */
  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
  }

  /**
   * Adds a Timeout entry with `endsRound: true` and `shown: null`. An entry with the same round id keeps its values and takes the new hash.
   *
   * @param input - The hash of the message of the maintainer wallet, the round id, the raw address of the player on turn and the send time.
   */
  async addTimeout(input: {
    readonly hash: string;
    readonly roundId: bigint;
    readonly player: string;
    readonly sentAt: number;
  }): Promise<void> {
    const entries = (await this.storage.get<PredictedEntry[]>(PREDICTED_KEY)) ?? [];
    const same = (entry: PredictedEntry): boolean => entry.kind === 'timeout' && entry.roundId === input.roundId;
    const added: PredictedEntry[] = entries.some(same)
      ? entries.map((entry) => (same(entry) ? { ...entry, hash: input.hash } : entry))
      : [...entries, { kind: 'timeout', ...input, endsRound: true, shown: null }];
    await this.storage.put<PredictedEntry[]>(PREDICTED_KEY, added);
  }

  /**
   * Removes the Timeout entry of the round id with the reason.
   *
   * @param roundId - The round id of the Timeout.
   * @param reason - The reason of the rollback.
   * @returns True when an entry was removed.
   */
  async removeTimeout(roundId: bigint, reason: 'messageExpired'): Promise<boolean> {
    const [entries, removed] = await Promise.all([
      this.storage.get<PredictedEntry[]>(PREDICTED_KEY),
      this.storage.get<RemovedEntry[]>(REMOVED_KEY)
    ]);
    const entry = entries?.find((candidate) => candidate.kind === 'timeout' && candidate.roundId === roundId);
    if (entries === undefined || entry === undefined) {
      return false;
    }

    await this.storage.put<PredictedEntry[] | RemovedEntry[]>({
      [PREDICTED_KEY]: entries.filter((candidate) => candidate !== entry),
      [REMOVED_KEY]: withRemoved(removed ?? [], [removedOf(entry, 'rolledBack', reason)])
    });

    return true;
  }

  /**
   * Gives the prediction field and the removed predictions of a state message. It stores the effect
   * of each entry as its `shown` effect (rule **Predicted values**).
   *
   * @param confirmed - The confirmed copy.
   * @param rules - The blind and the minimum players of the table.
   * @returns The prediction field, or null when no message is predicted, and the removed predictions.
   */
  async fieldOf(
    confirmed: TableCopy,
    rules: TableRules
  ): Promise<{ readonly prediction: PredictionField | null; readonly removedPredictions: RemovedPredictionMessage[] }> {
    const [entries, joins, removed] = await Promise.all([
      this.storage.get<PredictedEntry[]>(PREDICTED_KEY),
      this.storage.get<PendingJoin[]>(JOINS_KEY),
      this.storage.get<RemovedEntry[]>(REMOVED_KEY)
    ]);
    const listed = entries ?? [];
    const predicted = predictedCopyOf(confirmed, joins ?? [], listed, rules);
    const shown = listed.map((entry, index) => ({ ...entry, shown: predicted.effects[index] ?? null }));
    if (shown.length > 0) {
      await this.storage.put<PredictedEntry[]>(PREDICTED_KEY, shown);
    }

    return { prediction: predictionFieldOf(predicted, shown), removedPredictions: (removed ?? []).map(removedMessageOf) };
  }
}
