import { Timeout, UpkeepState } from '@stdg/contracts-ts/src/gen/GameTable.gen';
import { env, exports } from 'cloudflare:workers';
import { maintainerWalletOf } from '../src/wallet-object';
import { advanceBy, advanceTo, FAKE_START_MS } from './fake-clock';
import { sentMessageOf } from './sent-message';
import { addressOf } from './sockets';
import type { Cell } from '@ton/core';
import type { FakeTonApi } from './fake-ton-api';

/** The table, Alice and Bob of the Timeout tests. */
export const TABLE = addressOf(0x7a);
export const TABLE_RAW = TABLE.toRawString();
export const ALICE = addressOf(0xa1);
export const BOB = addressOf(0xb0);
/** The raw address of the maintainer wallet. */
export const MAINTAINER = maintainerWalletOf(env.MAINTAINER_SECRET_KEY).wallet.address.toRawString();

export const SEARCH_INTERVAL_MS = 3_000;
export const DEFAULT_ALARM_MARGIN_MS = 1_500;
export const FAILED_EXIT_CODE = 1100;
export const DEADLINE_MS = FAKE_START_MS + 60_000;
export const DEADLINE_ALARM_MS = DEADLINE_MS + DEFAULT_ALARM_MARGIN_MS;
export const NEXT_DEADLINE_MS = DEADLINE_MS + 600_000;

/** The Durable Object stub of the test table. */
export const tableStub = () => exports.TableObject.getByName(TABLE_RAW);

/** The stubs that an advance of the fake clock runs. */
export const stubs = () => [tableStub()];

/**
 * The `UpkeepState` event of a new round.
 *
 * @param roundId - The round id.
 * @param deadlineMs - The turn deadline in Unix milliseconds.
 * @returns The event cell. Bob is on turn.
 */
export const upkeepEvent = (roundId: number | bigint, deadlineMs: number): Cell =>
  UpkeepState.toCell(UpkeepState.create({ roundId: BigInt(roundId), playerOnTurn: BOB, turnDeadline: BigInt(deadlineMs / 1000) }));

/** What a Timeout of the maintainer does at the table: it fails, it starts a new round, or it gives these event cells. */
export type TimeoutOutcome =
  | { readonly exitCode: number }
  | { readonly nextRound: bigint }
  | { readonly events: readonly Cell[] };

/** The helpers that make Timeouts of the maintainer reach the fake chain. */
export interface TimeoutFixtures {
  /** Adds a table transaction for a Timeout of the maintainer. `traceOf` is the hash of the external message of the wallet. */
  readonly addTableTimeout: (roundId: bigint, outcome: TimeoutOutcome, traceOf?: string) => void;
  /** The fake chain applies the sent Timeout of position `index`: a wallet transaction and the next seqno. With an outcome, also the table transaction in its trace. */
  readonly applyTimeout: (index: number, outcome?: TimeoutOutcome) => void;
  /** Lets the deadline alarm fire with the block time at the turn deadline, so the table object sends a Timeout. */
  readonly fireDeadline: () => Promise<void>;
  /** Sends three Timeouts and lets each one fail with the exit code 1100. */
  readonly failThreeTimeouts: () => Promise<void>;
}

/**
 * Makes the Timeout helpers of one test.
 *
 * @param fake - The fake TON API.
 * @param takeLt - Gives the next lt of the fake chain.
 * @returns The helpers.
 */
export const timeoutFixtures = (fake: FakeTonApi, takeLt: () => bigint): TimeoutFixtures => {
  const addTableTimeout = (roundId: bigint, outcome: TimeoutOutcome, traceOf?: string): void => {
    const lt = takeLt();
    const effect =
      'exitCode' in outcome
        ? { exitCode: outcome.exitCode }
        : { events: ('events' in outcome ? outcome.events : [upkeepEvent(outcome.nextRound, NEXT_DEADLINE_MS)]).map((cell) => cell.toBoc().toString('base64')) };
    fake.transactions.push({
      account: TABLE_RAW,
      hash: `table-${lt}`,
      lt,
      nowMs: 0,
      inMessageHash: `timeout-${lt}`,
      traceOf,
      inMessage: { source: MAINTAINER, body: Timeout.toCell(Timeout.create({ roundId })).toBoc().toString('base64') },
      ...effect
    });
  };

  const applyTimeout = (index: number, outcome?: TimeoutOutcome): void => {
    const boc = fake.sentBocs.at(index);
    if (boc === undefined) {
      throw new Error(`No sent Timeout at position ${index}`);
    }

    const { seqno, roundId } = sentMessageOf(boc);
    fake.seqnos.set(MAINTAINER, seqno + 1);
    fake.transactions.push({ account: MAINTAINER, hash: `wallet-${index}`, lt: takeLt(), nowMs: 0, inMessageHash: `fake-hash-${index + 1}` });
    if (outcome !== undefined) {
      addTableTimeout(roundId, outcome, `fake-hash-${index + 1}`);
    }
  };

  const fireDeadline = async (): Promise<void> => {
    fake.blockTimeMs = DEADLINE_MS;
    await advanceTo(DEADLINE_ALARM_MS, stubs());
  };

  const failThreeTimeouts = async (): Promise<void> => {
    await fireDeadline();
    for (const index of [0, 1, 2]) {
      applyTimeout(index, { exitCode: FAILED_EXIT_CODE });
      await advanceBy(SEARCH_INTERVAL_MS, stubs());
    }
  };

  return { addTableTimeout, applyTimeout, fireDeadline, failThreeTimeouts };
};
