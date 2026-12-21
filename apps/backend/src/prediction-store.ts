import { predictedCopyOf, predictionFieldOf, removedMessageOf, removedOf, withRemoved } from './predictions';
import type { RelayedAction } from './chain-search';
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
   * Adds a relayed Pass, Leave or Join, by the predicted copy of the current lists. A Pass needs the
   * player on turn, a Leave needs a seat, and a Join needs no seat (a pending Join). A message with the
   * hash of a listed message adds nothing.
   *
   * @param input - The action, the relay hash, the raw address of the player wallet and the send time.
   * @param confirmed - The confirmed copy.
   * @param rules - The blind and the minimum players of the table.
   * @returns True when a list changed.
   */
  async addRelayed(
    input: { readonly action: RelayedAction; readonly hash: string; readonly player: string; readonly sentAt: number },
    confirmed: TableCopy,
    rules: TableRules
  ): Promise<boolean> {
    const { action, hash, player, sentAt } = input;
    const [entries, joins] = await Promise.all([
      this.storage.get<PredictedEntry[]>(PREDICTED_KEY),
      this.storage.get<PendingJoin[]>(JOINS_KEY)
    ]);
    const listed = entries ?? [];
    const pending = joins ?? [];
    if (listed.some((entry) => entry.hash === hash) || pending.some((join) => join.hash === hash)) {
      return false;
    }

    const { copy } = predictedCopyOf(confirmed, pending, listed, rules);
    const seated = copy.seats.some((seat) => seat.player === player);
    const onTurn = copy.playerOnTurn === player;
    if (action === 'join') {
      if (seated) {
        return false;
      }

      await this.storage.put<PendingJoin[]>(JOINS_KEY, [...pending, { hash, player }]);

      return true;
    }
    if (action === 'pass' ? !onTurn : !seated) {
      return false;
    }

    const entry: PredictedEntry = { kind: action, hash, roundId: confirmed.roundId, player, sentAt, endsRound: action === 'pass' || onTurn, shown: null };
    await this.storage.put<PredictedEntry[]>(PREDICTED_KEY, [...listed, entry]);

    return true;
  }

  /**
   * Ends the prediction of a relayed message whose search ended: the entry with that hash leaves the
   * list as rolled back, and the pending Join with that hash leaves its list with no record.
   *
   * @param hash - The relay hash of the message.
   * @param end - The reason: no transaction came, or a transaction before the table failed with the exit code.
   * @returns True when a list changed.
   */
  async endRelayed(hash: string, end: { readonly reason: 'messageExpired' } | { readonly reason: 'exitCode'; readonly exitCode: number }): Promise<boolean> {
    const [entries, joins, removed] = await Promise.all([
      this.storage.get<PredictedEntry[]>(PREDICTED_KEY),
      this.storage.get<PendingJoin[]>(JOINS_KEY),
      this.storage.get<RemovedEntry[]>(REMOVED_KEY)
    ]);
    const entry = entries?.find((candidate) => candidate.hash === hash);
    const hasJoin = joins?.some((join) => join.hash === hash) ?? false;
    if (entry === undefined && !hasJoin) {
      return false;
    }

    await this.storage.put<PredictedEntry[] | PendingJoin[] | RemovedEntry[]>({
      ...(entry === undefined
        ? {}
        : {
            [PREDICTED_KEY]: (entries ?? []).filter((candidate) => candidate !== entry),
            [REMOVED_KEY]: withRemoved(removed ?? [], [removedOf(entry, 'rolledBack', end.reason, 'exitCode' in end ? end.exitCode : undefined)])
          }),
      ...(hasJoin ? { [JOINS_KEY]: (joins ?? []).filter((join) => join.hash !== hash) } : {})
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
