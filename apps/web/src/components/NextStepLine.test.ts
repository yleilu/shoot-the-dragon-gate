import { describe, expect, test } from 'bun:test';
import type { ReadyTableView, SeatView, TurnView } from '@/chain/types';
import { UNIT } from '@/game/format';
import type { ChannelState, MaintainerStatus } from '@/chain/types';
import { estimatedCountdown, turnCountdown } from '@/game/countdown';
import { shownTurn } from '@/game/prediction';
import { type NextStepInput, nextStepText } from './NextStepLine';

const DEADLINE = 1000;

const createSeat = (overrides: Partial<SeatView> = {}): SeatView => ({
  seatKey: 0,
  player: 'Bob',
  paid: true,
  pendingSkip: false,
  timeoutCount: 0,
  ...overrides,
});

const createTurn = (overrides: Partial<TurnView> = {}): TurnView => ({
  seatKey: 0,
  player: 'Bob',
  gate1: 2,
  gate2: 8,
  deadline: DEADLINE,
  ...overrides,
});

const createTable = (overrides: Partial<ReadyTableView> = {}): ReadyTableView => ({
  address: '0:00',
  isTestTable: true,
  label: 'Test table',
  read: 'ready',
  ready: true,
  config: { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6, version: '0.1.0' },
  compatible: true,
  seats: [createSeat(), createSeat({ seatKey: 1, player: 'Alice', paid: false })],
  balances: new Map(),
  pot: UNIT,
  potNumber: 1,
  lastPotChange: UNIT,
  roundId: 1n,
  turn: createTurn(),
  prediction: null,
  rollbacks: [],
  history: [],
  skipMarks: new Set(),
  shoeCopy: [],
  cardsLeft: 50,
  queueCopy: [],
  queueFiller: false,
  nextCardsResult: null,
  lastTimeout: null,
  timeoutFailing: null,
  readFailed: false,
  outOfDateVersion: null,
  ...overrides,
});

const LABEL = 'No move, next round';

const createMaintainer = (state: MaintainerStatus['state'] = 'ok'): MaintainerStatus => ({
  address: '0:aa',
  ton: UNIT,
  timeoutsSent: 0,
  state,
});

// The page computes the countdown once. The test does the same, with the chain time and the channel of the input.
const createInput = ({ chainTime = DEADLINE - 24, ...overrides }: Partial<NextStepInput> & { readonly chainTime?: number } = {}): NextStepInput => {
  const { table = createTable(), mode = 'simulated', tableChannel = null } = overrides;
  const stale = mode === 'testnet' && tableChannel !== null && !tableChannel.live;
  const turn = shownTurn(table);
  const countdown = turn === null ? null : turn.kind === 'confirmed' ? turnCountdown(turn.turn, chainTime, stale) : estimatedCountdown(turn.deadline, chainTime, stale);

  return {
    table,
    turn,
    countdown,
    mode,
    maintainer: createMaintainer(),
    shownLabel: null,
    screensAfter: 0,
    tableChannel,
    names: new Map(),
    ...overrides,
  };
};

const offline = (lastUpdate: number | null): ChannelState => ({ live: false, lastUpdate, paused: false });

const UNKNOWN = `0:${'ab'.repeat(30)}12cd`;

describe('nextStepText', () => {
  test('the Next step line gives no full-address hint for a player with a name', () => {
    const table = createTable({ turn: createTurn({ player: UNKNOWN }) });

    const step = nextStepText(createInput({ table, names: new Map([[UNKNOWN, 'Bobby']]) }));

    expect(step.text).toBe('Shoot or Pass for Bobby.');
    expect(step.unknown).toBeNull();
  });

  test('the Next step line names an unknown player by its short address', () => {
    const table = createTable({ turn: createTurn({ player: UNKNOWN }), seats: [createSeat({ player: UNKNOWN }), createSeat({ seatKey: 1, player: 'Alice' })] });

    const live = nextStepText(createInput({ table, shownLabel: LABEL }));
    const idle = nextStepText(createInput({ table }));

    expect(live.text).toContain("0:abab…12cd's turn runs");
    expect(live.text).not.toContain(UNKNOWN);
    expect(idle.text).toBe('Shoot or Pass for 0:abab…12cd.');
    expect(idle.unknown).toEqual({ label: '0:abab…12cd', address: UNKNOWN });
    expect(nextStepText(createInput()).unknown).toBeNull();
  });

  test('waiting screen before an expired turn', () => {
    const step = nextStepText(createInput({ chainTime: DEADLINE, shownLabel: LABEL }));

    expect(step.rule).toBe(1);
    expect(step.live).toBe(false);
    expect(step.warn).toBe(true);
    expect(step.text.startsWith("⚠ Bob's turn is expired.")).toBe(true);
    expect(step.text).not.toContain('⚠ ⚠');
    expect(step.text).toContain('Wait for the Timeout. The maintainer sends it.');
    expect(step.text.endsWith('Click "No move, next round" on the on-turn card.')).toBe(true);
  });

  test('live fact first', () => {
    const step = nextStepText(createInput({ shownLabel: LABEL }));

    expect(step.text).toBe('Bob\'s turn runs · 24 s left. Click "No move, next round" to go to it.');
    expect(step.timer).toBe('24 s left');
    expect(step.rule).toBe(1);
    expect(step.live).toBe(true);
    expect(step.warn).toBe(false);
  });

  test('more screens wait', () => {
    const one = nextStepText(createInput({ shownLabel: LABEL, screensAfter: 1 }));
    const two = nextStepText(createInput({ shownLabel: LABEL, screensAfter: 2 }));

    expect(one.text).toContain(
      '1 more screen waits before it: click "No move, next round", or click "Skip to now" to go to the turn now.',
    );
    expect(two.text).toContain('2 more screens wait before it');
  });

  test('warn at 10 s', () => {
    const at10 = nextStepText(createInput({ shownLabel: LABEL, chainTime: DEADLINE - 10 }));
    const at11 = nextStepText(createInput({ shownLabel: LABEL, chainTime: DEADLINE - 11 }));

    expect(at10.warn).toBe(true);
    expect(at10.text.startsWith('⚠ ')).toBe(true);
    expect(at10.text).not.toContain('⚠ ⚠');
    expect(at11.warn).toBe(false);
    expect(at11.text).not.toContain('⚠');
  });

  test('testnet too low', () => {
    const input = createInput({ mode: 'testnet', chainTime: DEADLINE, maintainer: createMaintainer('too low') });

    expect(nextStepText(input).text).toBe(
      'The maintainer TON is too low, so no Timeout comes. The backend operator must fund the maintainer wallet.',
    );
  });

  test('simulated too low asks for the faucet', () => {
    const step = nextStepText(createInput({ chainTime: DEADLINE, maintainer: createMaintainer('too low') }));

    expect(step.rule).toBe(2);
    expect(step.text).toBe('The maintainer TON is too low. Press "Faucet +10 TON" in the status bar.');
  });

  test('testnet Timeout failing', () => {
    const table = createTable({ timeoutFailing: { exitCode: 1100 } });
    const input = createInput({ table, mode: 'testnet', chainTime: DEADLINE, maintainer: createMaintainer('ok') });

    expect(nextStepText(input).text).toBe('The Timeouts of this round fail with exit code 1100. Report it as a defect, with the code.');
  });

  test('no testnet text names the faucet', () => {
    const table = createTable({ timeoutFailing: { exitCode: 1100 } });
    const states = ['ok', 'too low'] as const;

    for (const state of states) {
      for (const shownLabel of [null, LABEL]) {
        const input = createInput({ table, mode: 'testnet', chainTime: DEADLINE, maintainer: createMaintainer(state), shownLabel });

        expect(nextStepText(input).text).not.toContain('Faucet');
      }
    }
  });

  test('rule 0 offline', () => {
    const lastUpdate = Date.UTC(2026, 11, 22, 17, 5, 51) / 1000;
    const input = createInput({ mode: 'testnet', tableChannel: offline(lastUpdate), shownLabel: LABEL });
    const step = nextStepText(input);

    expect(step.rule).toBe(0);
    expect(step.text.startsWith('⚠ The table connection dropped at 17:05:51.')).toBe(true);
    expect(step.text).toContain('The console connects again. The turn, the time left, the balances and the Timeout state can be old.');
    expect(step.text).toContain('Bob\'s turn runs · ≤ 24 s left. Click "No move, next round" to go to it.');
  });

  test('rule 0 before the first update', () => {
    const step = nextStepText(createInput({ mode: 'testnet', tableChannel: offline(null) }));

    expect(step.rule).toBe(0);
    expect(step.text.startsWith('⚠ The table connection dropped before the first update.')).toBe(true);
  });

  test('a live table channel gives no rule 0', () => {
    const step = nextStepText(createInput({ mode: 'testnet', tableChannel: { live: true, lastUpdate: 5, paused: false } }));

    expect(step.rule).not.toBe(0);
  });

  test('rule 3 has a final period', () => {
    const table = createTable({ turn: null });

    expect(nextStepText(createInput({ table, shownLabel: LABEL })).text).toBe('Click "No move, next round" on the on-turn card.');
  });

  test('a player name comes from the names map', () => {
    const names = new Map([['Bob', 'Bobby']]);

    expect(nextStepText(createInput({ shownLabel: LABEL, names })).text).toStartWith("Bobby's turn runs");
  });

  test('too few seated players asks for more players', () => {
    const table = createTable({ seats: [createSeat()], turn: null });
    const step = nextStepText(createInput({ table }));

    expect(step.rule).toBe(4);
    expect(step.text).toContain('Join more players');
  });

  test('a waiting turn asks the player on turn to Shoot or Pass', () => {
    const step = nextStepText(createInput({ maintainer: createMaintainer('too low') }));

    expect(step.rule).toBe(5);
    expect(step.text).toBe('Shoot or Pass for Bob.');
  });

  test('no turn and no screen waits for the next round', () => {
    const step = nextStepText(createInput({ table: createTable({ turn: null }) }));

    expect(step.rule).toBe(6);
    expect(step.text).toBe('Wait for the next round.');
  });

  test('rule 4 counts the seated players of the shown copy', () => {
    // The confirmed copy has 2 seats. A predicted Leave of Alice leaves 1 seat and no turn.
    const seats = [createSeat({ seatKey: 0, player: 'Bob' }), createSeat({ seatKey: 1, player: 'Alice' })];
    const table = createTable({
      seats,
      turn: null,
      prediction: {
        seats: [seats[0] ?? createSeat()],
        balances: new Map(),
        pot: UNIT,
        turn: null,
        messages: [{ kind: 'leave', hash: 'h', roundId: 1n, player: 'Alice', sentAt: 976, endsRound: false }],
      },
    });
    const step = nextStepText(createInput({ table }));

    expect(step.rule).toBe(4);
    expect(step.text).toBe('Join more players: 1 seated, 2 needed.');
  });

  describe('a predicted turn', () => {
    // Alice timed out at 976: Bob is on turn, with the estimated deadline 976 + 30 = 1006.
    const predicted = (): ReadyTableView =>
      createTable({
        turn: createTurn({ seatKey: 1, player: 'Alice' }),
        prediction: {
          seats: [createSeat({ seatKey: 1, player: 'Alice' }), createSeat({ seatKey: 0, player: 'Bob' })],
          balances: new Map(),
          pot: UNIT,
          turn: { seatKey: 0, player: 'Bob' },
          messages: [{ kind: 'timeout', hash: 'h', roundId: 1n, player: 'Alice', sentAt: 976, endsRound: true }],
        },
      });

    test('rule 5 for a predicted turn', () => {
      const step = nextStepText(createInput({ table: predicted() }));

      expect(step.rule).toBe(5);
      expect(step.text).toBe('Wait for the chain to start the turn of Bob.');
    });

    test('rule 1 with a predicted turn', () => {
      const step = nextStepText(createInput({ table: predicted(), shownLabel: LABEL, chainTime: 982 }));

      expect(step.rule).toBe(1);
      expect(step.text).toBe('Bob\'s turn runs · ≈ 24 s left. Click "No move, next round" to go to it.');
      expect(step.timer).toBe('≈ 24 s left');
    });

    test('a predicted turn at ≈ 0 s is never expired', () => {
      const idle = nextStepText(createInput({ table: predicted(), chainTime: 5000 }));
      const waiting = nextStepText(createInput({ table: predicted(), shownLabel: LABEL, chainTime: 5000 }));

      expect(idle.rule).toBe(5);
      expect(waiting.rule).toBe(1);
      expect(waiting.text).toBe('⚠ Bob\'s turn runs · ≈ 0 s left. Click "No move, next round" to go to it.');
      expect(waiting.text).not.toContain("turn is expired");
    });
  });
});
