import { describe, expect, test } from 'bun:test';
import { applyEffect, effectOfEvents, effectOfMessage } from '../../../../backend/src/prediction-rules';
import type { MessageEffect, PredictedKind, TableRules } from '../../../../backend/src/prediction-rules';
import { foldTransactions } from '../../../../backend/src/table-fold';
import type { TableCopy, TableTransaction } from '../../../../backend/src/table-fold';
import { UNIT } from '../../game/format';
import { PLAYER_NAMES } from '../players';
import { copyFromGetters, expectOk, startTestChain, tableTransactionOfSandbox, testTableOf, tickAt } from './support';

// A differential test of the prediction rules of the backend (architecture.md, *Table object*): a
// random game on @ton/sandbox runs the real contract. Each Timeout, Pass or Leave has a predicted
// effect from the copy before it. The test compares that effect and the predicted copy with what the
// contract did, up to the draw of the next round.

/** The seed of the action generator. The sandbox keeps its own fixed random seed, so the draws repeat. */
const ACTION_SEED = 20261222;
const ACTION_COUNT = 200;
/** The rules of the test table of `start.ts`: a blind of one unit and 2 players at least. */
const RULES: TableRules = { blind: UNIT, minPlayers: 2 };

// A small seeded generator (mulberry32). It gives a number in [0, 1).
const randomOf = (seed: number): (() => number) => {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const valuesOf = ({ seats, balances, pot, playerOnTurn }: TableCopy) => ({ seats, balances, pot, playerOnTurn });

// The copy after the events of the transaction up to and with its first `RoundStarted`.
const confirmedUpToDraw = (before: TableCopy, { lt, events }: TableTransaction): TableCopy => {
  const started = events.findIndex(({ $ }) => $ === 'RoundStarted');
  const upToDraw = started === -1 ? events : events.slice(0, started + 1);
  const folded = foldTransactions(before, [{ lt, events: upToDraw }]);
  const first = events[started];
  if (first?.$ === 'RoundStarted') {
    return { ...folded, playerOnTurn: first.player.toRawString() };
  }

  return { ...folded, playerOnTurn: events.some(({ $ }) => $ === 'RoundEnded') ? null : before.playerOnTurn };
};

// The labels of the cases of an effect, for the coverage check.
const coverageOf = (effect: MessageEffect): string[] => [
  ...effect.steps.map((step) => ('outcome' in step ? `${step.step}:${step.outcome}` : 'reason' in step ? `${step.step}:${step.reason}` : step.step)),
  ...(effect.turn.passed ? (effect.turn.next === null ? ['next:null'] : ['next:player']) : ['turn:notPassed'])
];

describe('prediction rules against the contract', () => {
  test('architecture#9 a random sequence of Timeouts, Passes, Leaves and Joins on the sandbox: each predicted effect equals the effect of the contract', async () => {
    const started = await startTestChain();
    const { chain, world } = started;
    const tableAddress = world.testTable.address;
    const { address } = testTableOf(chain);
    const raw = new Map(world.players.map(({ name, wallet }) => [name, wallet.address.toRawString()]));
    const random = randomOf(ACTION_SEED);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const newTransactions = async (afterLt: bigint): Promise<TableTransaction[]> =>
      (await world.blockchain.getTransactions(tableAddress))
        .filter(({ lt }) => lt > afterLt)
        .map(tableTransactionOfSandbox)
        .sort((a, b) => (a.lt < b.lt ? -1 : 1));
    const highestLt = async (): Promise<bigint> =>
      (await world.blockchain.getTransactions(tableAddress)).reduce((last, { lt }) => (lt > last ? lt : last), 0n);
    let copy = await copyFromGetters(started, await highestLt());
    const covered = new Set<string>();
    const nameOf = (player: string): string => PLAYER_NAMES.find((name) => raw.get(name) === player) ?? player;

    for (let step = 0; step < ACTION_COUNT; step += 1) {
      const before = copy;
      const seated = PLAYER_NAMES.filter((name) => before.seats.some(({ player }) => player === raw.get(name)));
      const unseated = PLAYER_NAMES.filter((name) => !seated.includes(name));
      const onTurn = before.playerOnTurn === null ? undefined : PLAYER_NAMES.find((name) => raw.get(name) === before.playerOnTurn);
      const draw = random();
      let kind: PredictedKind | 'join';
      if (onTurn !== undefined && draw < 0.25) {
        kind = 'timeout';
      } else if (onTurn !== undefined && draw < 0.6) {
        kind = 'pass';
      } else if (seated.length > 0 && draw < 0.75) {
        kind = 'leave';
      } else {
        kind = 'join';
      }
      if (kind === 'join' && unseated.length === 0) {
        kind = 'leave';
      }

      let actor: string;
      let predicted: MessageEffect | null = null;
      if (kind === 'join') {
        actor = pick(unseated);
        const player = raw.get(actor) ?? '';
        if ((before.balances[player] ?? 0n) < RULES.blind) {
          expectOk(`step ${step} deposit`, await chain.deposit(actor, address, BigInt(1 + Math.floor(random() * 3)) * UNIT));
        }
        expectOk(`step ${step} join`, await chain.join(actor, address));
      } else {
        actor = kind === 'leave' ? pick(seated) : (onTurn ?? '');
        const player = raw.get(actor) ?? '';
        predicted = effectOfMessage(before, { kind, player }, RULES);
        if (kind === 'timeout') {
          await tickAt(started, before.turnDeadlineMs ?? 0);
        } else if (kind === 'pass') {
          expectOk(`step ${step} pass`, await chain.pass(actor, address));
        } else {
          expectOk(`step ${step} leave`, await chain.leave(actor, address));
        }
      }

      const transactions = await newTransactions(before.lastLt);
      copy = foldTransactions(before, transactions);
      if (predicted === null) {
        if (kind !== 'join') {
          throw new Error(`step ${step} ${kind} of ${nameOf(raw.get(actor) ?? '')} has no prediction`);
        }
        continue;
      }

      const events = transactions.flatMap((transaction) => transaction.events);
      const actual = effectOfEvents(events);
      const player = raw.get(actor) ?? '';
      expect({ step, kind, player, effect: actual }).toEqual({ step, kind, player, effect: predicted });

      const confirmed = confirmedUpToDraw(before, { lt: copy.lastLt, events });
      expect({ step, kind, player, copy: valuesOf(confirmed) }).toEqual({
        step,
        kind,
        player,
        copy: valuesOf(applyEffect(before, predicted)),
      });
      coverageOf(predicted).forEach((label) => covered.add(label));
    }

    // `potEnded` is not in the list: a Timeout, a Pass or a Leave never ends a pot. A blind charge
    // raises the pot and the paid count together, a removal lowers the paid count, and only a winning
    // Shoot lowers the pot, in a transaction that runs the pot check (seats.tolk `potCheckEnds`,
    // handlers.tolk). So `pot >= paid * blind` holds before each message.
    expect([...covered]).toEqual(
      expect.arrayContaining([
        'roundEnded:timeout',
        'roundEnded:pass',
        'roundEnded:leave',
        'seatRemoved:timeout',
        'seatRemoved:leave',
        'seatRemoved:shortTurn',
        'turnSkipped',
        'blindCharged',
        'next:null',
        'turn:notPassed',
      ]),
    );
  });
});
