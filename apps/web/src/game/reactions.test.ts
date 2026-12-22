import { describe, expect, test } from 'bun:test';
import { OPEN_BOUNCE_WINDOW_S } from '../chain/simulated/open-window';
import type { ChainSnapshot, SeatView, TableView } from '../chain/types';
import { UNIT } from './format';
import { amountReaction, joinShortAmount, moveOkText, nextCardsReaction, openReaction, tableActionReaction } from './reactions';
import { fullShoe } from './shoe-copy';

const TABLE = '0:aa';
const ADDRESSES = { Alice: '0:01', Bob: '0:02', Carol: '0:03' } as const;
const START_SECONDS = Date.parse('2026-12-19T12:00:00Z') / 1e3;

const seat = (player: string, seatKey: number): SeatView => ({ seatKey, player, paid: true, pendingSkip: false, timeoutCount: 0 });

/** A 1-deck table with Bob on turn on 3 and 9, Alice seated second, a pot of 10 and Carol on the bench. */
const createTable = (overrides: Partial<TableView> = {}): TableView => ({
  address: TABLE,
  isTestTable: true,
  label: 'Test table',
  read: 'ready',
  ready: true,
  config: { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6, version: '0.1.0' },
  compatible: true,
  seats: [seat('Bob', 1), seat('Alice', 2)],
  balances: new Map([
    [ADDRESSES.Bob, 6n * UNIT],
    [ADDRESSES.Alice, 40n * UNIT],
    [ADDRESSES.Carol, UNIT - 1n],
  ]),
  pot: 10n * UNIT,
  potNumber: 1,
  lastPotChange: null,
  roundId: 7n,
  turn: { seatKey: 1, player: 'Bob', gate1: 2, gate2: 8, deadline: START_SECONDS + 30 },
  prediction: null,
  rollbacks: [],
  history: [],
  skipMarks: new Set(),
  shoeCopy: fullShoe(1),
  cardsLeft: 52,
  queueCopy: [],
  queueFiller: false,
  nextCardsResult: null,
  lastTimeout: null,
  timeoutFailing: null,
  readFailed: false,
  outOfDateVersion: null,
  ...overrides,
});

const createSnapshot = (table: TableView = createTable()): ChainSnapshot => ({
  mode: 'simulated',
  chainTime: START_SECONDS + 31,
  timeOffset: 0,
  players: Object.entries(ADDRESSES).map(([name, address]) => ({ name, address, ton: 10n * UNIT, dgs: 150n * UNIT })),
  maintainer: { address: '0:ff', ton: UNIT, timeoutsSent: 0, state: 'ok' },
  tables: [table],
  openLog: [],
  pendingOpen: null,
  connecting: false,
  consoleChannel: null,
  tableChannels: new Map(),
});

const refusal = (exitCode: number, name: string) => ({ ok: false, exitCode, name }) as const;

describe('tableActionReaction', () => {
  test('demo#8 an accepted action shows ok', () => {
    expect(tableActionReaction({ ok: true }, { player: 'Bob', action: 'Pass' }, createSnapshot(), TABLE)).toEqual({ kind: 'ok' });
  });

  test('demo#8 an accepted Deposit shows the table balance before and after', () => {
    expect(tableActionReaction({ ok: true }, { player: 'Bob', action: 'Deposit', amount: 5n * UNIT, before: UNIT }, createSnapshot(), TABLE)).toEqual({
      kind: 'ok',
      text: 'ok · Table 1.00 → 6.00 DGS',
    });
  });

  test('demo#8 1203 shows the balance and the blind, and the fix shows the missing amount', () => {
    const reaction = tableActionReaction(refusal(1203, 'JoinBelowBlind'), { player: 'Carol', action: 'Join' }, createSnapshot(), TABLE);

    expect(reaction).toEqual({
      kind: 'refused',
      head: '1203 JoinBelowBlind',
      why: 'Why: The table balance of Carol is 0.999999999 DGS. A Join needs one blind: 1.00 DGS.',
      fix: 'Fix: Deposit 0.000000001 DGS or more, then press Join.',
    });
  });

  test('demo#8 1402 with different gate ranks shows k 2, the loss, the balance and the max bet', () => {
    const reaction = tableActionReaction(refusal(1402, 'BalanceTooLow'), { player: 'Bob', action: 'Shoot', bet: 4n * UNIT }, createSnapshot(), TABLE);

    expect(reaction).toMatchObject({
      why: 'Why: The bet is 4.00 DGS. A loss can cost 2× the bet: 8.00 DGS. The balance is 6.00 DGS.',
      fix: 'Fix: Set a bet of 3.00 DGS or less, for example with Max. Or deposit 2.00 DGS.',
    });
  });

  test('demo#8 1402 with equal gate ranks shows k 3 and a max bet of one third of the balance', () => {
    const table = createTable({ turn: { seatKey: 1, player: 'Bob', gate1: 5, gate2: 18, deadline: START_SECONDS + 30 } });
    const reaction = tableActionReaction(refusal(1402, 'BalanceTooLow'), { player: 'Bob', action: 'Shoot', bet: 3n * UNIT }, createSnapshot(table), TABLE);

    expect(reaction).toMatchObject({
      why: 'Why: The bet is 3.00 DGS. A loss can cost 3× the bet: 9.00 DGS. The balance is 6.00 DGS.',
      fix: 'Fix: Set a bet of 2.00 DGS or less, for example with Max. Or deposit 3.00 DGS.',
    });
  });

  test('demo#8 1400 and 1401 show the bet, the blind, the pot and the max bet', () => {
    const snapshot = createSnapshot();

    expect(tableActionReaction(refusal(1400, 'BetBelowBlind'), { player: 'Bob', action: 'Shoot', bet: 0n }, snapshot, TABLE)).toMatchObject({
      why: 'Why: The bet is 0.00 DGS. The blind is 1.00 DGS.',
      fix: 'Fix: Set a bet of 1.00 DGS or more, for example with Min.',
    });
    expect(tableActionReaction(refusal(1401, 'BetAbovePot'), { player: 'Bob', action: 'Shoot', bet: 11n * UNIT }, snapshot, TABLE)).toMatchObject({
      why: 'Why: The bet is 11.00 DGS. The pot is 10.00 DGS.',
      fix: 'Fix: Set a bet of 3.00 DGS or less, for example with Max.',
    });
  });

  test('demo#8 1302 shows the turn deadline and the chain time with hours, minutes and seconds', () => {
    expect(tableActionReaction(refusal(1302, 'TurnExpired'), { player: 'Bob', action: 'Pass' }, createSnapshot(), TABLE)).toMatchObject({
      why: 'Why: The turn deadline was 12:00:30. The chain time is 12:00:31.',
    });
  });

  test('demo#8 1301 names the player on turn and the player of the row', () => {
    expect(tableActionReaction(refusal(1301, 'NotOnTurn'), { player: 'Carol', action: 'Shoot', bet: UNIT }, createSnapshot(), TABLE)).toMatchObject({
      why: 'Why: The turn is with Bob, not with Carol.',
      fix: 'Fix: Press Shoot or Pass on the on-turn card of Bob.',
    });
  });

  test('demo#8 1300 shows the seated players, the min players and the missing players', () => {
    const table = createTable({ seats: [seat('Bob', 1)], turn: null });

    expect(tableActionReaction(refusal(1300, 'NoTurn'), { player: 'Bob', action: 'Pass' }, createSnapshot(table), TABLE)).toMatchObject({
      why: 'Why: No turn waits. The table has 1 seated players and needs 2.',
      fix: 'Fix: Join 1 more players.',
    });
  });

  test('demo#8 1500 shows the place of the seat, and 1200 shows the fallback why line', () => {
    const snapshot = createSnapshot();

    expect(tableActionReaction(refusal(1200, 'AlreadySeated'), { player: 'Alice', action: 'Join' }, snapshot, TABLE)).toMatchObject({
      why: 'Why: No action of the console causes this code.',
    });
    expect(tableActionReaction(refusal(1500, 'SeatedWithdraw'), { player: 'Alice', action: 'Withdraw', amount: UNIT }, snapshot, TABLE)).toMatchObject({
      why: 'Why: Alice has seat 2. A seated player cannot withdraw.',
    });
  });

  test('demo#8 1202 shows the max seats, and 1501 the amount and the balance', () => {
    const snapshot = createSnapshot();

    expect(tableActionReaction(refusal(1202, 'TableFull'), { player: 'Carol', action: 'Join' }, snapshot, TABLE)).toMatchObject({
      why: 'Why: All 6 seats are in use.',
    });
    expect(tableActionReaction(refusal(1501, 'AboveBalance'), { player: 'Carol', action: 'Withdraw', amount: UNIT }, snapshot, TABLE)).toMatchObject({
      why: 'Why: The Withdraw asks for 1.00 DGS. The balance of Carol is 0.999999999 DGS.',
      fix: 'Fix: Withdraw 0.999999999 DGS or less.',
    });
  });

  test('demo#8 47 shows the wallet balance and the amount of the Deposit', () => {
    expect(tableActionReaction(refusal(47, 'BalanceError'), { player: 'Carol', action: 'Deposit', amount: 151n * UNIT }, createSnapshot(), TABLE)).toEqual({
      kind: 'refused',
      head: '47 BalanceError',
      why: 'Why: The wallet of Carol holds 150.00 DGS. The Deposit asks for 151.00 DGS.',
      fix: 'Fix: Deposit 150.00 DGS or less. Or press "+100 DGS" for Carol on the lobby page.',
    });
  });

  test('demo#8 C5 shows the TON of the wallet, the TON of the message and the TON that the action needs', () => {
    const result = { ok: false, code: 'C5', name: 'WalletTonLow', ton: 50_000_000n, messageTon: 60_000_000n } as const;

    expect(tableActionReaction(result, { player: 'Carol', action: 'Join' }, createSnapshot(), TABLE)).toEqual({
      kind: 'refused',
      head: 'C5 WalletTonLow',
      why: 'Why: Carol holds 0.05 TON. The Join needs 0.07 TON: 0.06 TON for the message and 0.01 TON for the wallet fee.',
      fix: 'Fix: Press "+10 TON" for Carol on the lobby page.',
    });
  });

  test('demo#8 C5 in testnet mode tells the tester to send TON to the address of the wallet, with no faucet step', () => {
    const result = { ok: false, code: 'C5', name: 'WalletTonLow', ton: 50_000_000n, messageTon: 60_000_000n, address: '0QAAddress' } as const;

    expect(tableActionReaction(result, { player: 'Carol', action: 'Join' }, { ...createSnapshot(), mode: 'testnet' }, TABLE)).toMatchObject({
      head: 'C5 WalletTonLow',
      fix: 'Fix: Send TON to 0QAAddress',
    });
  });

  test('demo#8 R1 shows the reason of the relay as the why text, with a fix text', () => {
    const result = { ok: false, code: 'R1', name: 'RelayRefused', error: 'the wallet does not have the code of wallet v5r1' } as const;

    expect(tableActionReaction(result, { player: 'Carol', action: 'Join' }, createSnapshot(), TABLE)).toEqual({
      kind: 'refused',
      head: 'R1 RelayRefused',
      why: 'Why: The relay of the backend refused the message: the wallet does not have the code of wallet v5r1.',
      fix: 'Fix: Report it as a defect, with the reason.',
    });
  });

  test('demo#8 R2 tells the tester that the console could not reach the backend', () => {
    const result = { ok: false, code: 'R2', name: 'BackendUnreachable' } as const;

    expect(openReaction(result, 'Carol', 'simulated')).toEqual({
      kind: 'refused',
      head: 'R2 BackendUnreachable',
      why: 'Why: The console could not reach the relay of the backend, or the relay gave no answer within 10 s.',
      fix: 'Fix: Check that the backend runs and that this browser has a network connection. Then act again.',
    });
  });

  test('demo#8 R3 shows the action and the expiry time of the message', () => {
    // 12:01:00 UTC on 2026-12-19.
    const result = { ok: false, code: 'R3', name: 'MessageExpired', expiry: Date.parse('2026-12-19T12:01:00Z') / 1e3 } as const;

    expect(tableActionReaction(result, { player: 'Carol', action: 'Leave' }, createSnapshot(), TABLE)).toEqual({
      kind: 'refused',
      head: 'R3 MessageExpired',
      why: 'Why: The message of the Leave did not reach the chain before it expired at 12:01:00. 10 s after that time, the console still had no event and no refusal of it.',
      fix: 'Fix: Act again. When this repeats, check that the backend runs.',
    });
  });

  test('demo#8 C6 shows the round of the screen and the round of the chain', () => {
    const result = { ok: false, code: 'C6', name: 'StaleScreen', shown: 7n, round: 8n } as const;

    expect(tableActionReaction(result, { player: 'Bob', action: 'Shoot', bet: UNIT }, createSnapshot(), TABLE)).toMatchObject({
      head: 'C6 StaleScreen',
      why: 'Why: This screen shows round 7. The chain is at round 8, or a Shoot or a Pass of round 7 waits for its result.',
    });
  });

  test('demo#8 -1 shows the MAJOR.MINOR of the table and of the console', () => {
    const result = { ok: false, code: '-1', name: 'VersionMismatch', tableVersion: '0.2', consoleVersion: '0.1' } as const;

    expect(tableActionReaction(result, { player: 'Alice', action: 'Join' }, createSnapshot(), TABLE)).toEqual({
      kind: 'refused',
      head: '-1 VersionMismatch',
      why: 'Why: The table has version 0.2. The console has version 0.1. The console sends no action of a player wallet to a table with a different MAJOR.MINOR.',
      fix: 'Fix: Use a table of version 0.1. Or use a console build of version 0.2 for this table.',
    });
  });
});

describe('moveOkText', () => {
  test('moveOkText gives the table balance before and after', () => {
    expect(moveOkText(40n * UNIT, 50n * UNIT)).toBe('ok · Table 40.00 → 50.00 DGS');
  });
});

describe('amountReaction', () => {
  test('demo#8 an amount refusal shows the text, the decimals and the action', () => {
    expect(amountReaction({ ok: false, code: 'C3', name: 'TooManyDecimals', text: '0.0000000001', decimals: 10 }, 'Deposit', 'simulated')).toMatchObject({
      head: 'C3 TooManyDecimals',
      why: 'Why: "0.0000000001" has 10 decimals. DGS has 9 decimals.',
    });
    expect(amountReaction({ ok: false, code: 'C7', name: 'ZeroAmount', text: '0' }, 'Withdraw', 'simulated')).toMatchObject({
      why: 'Why: The amount is 0 DGS. The Withdraw must move an amount greater than 0.',
    });
  });
});

describe('openReaction', () => {
  const params = { blind: UNIT, turnTime: 30, deckCount: 5, minPlayers: 5, maxSeats: 4 } as const;

  test('demo#8 a lobby refusal shows the values of the form', () => {
    const entry = { queryId: 1n, opener: 'Alice', params, result: refusal(1003, 'MinAboveMax') };

    expect(openReaction(entry, 'Alice', 'simulated')).toMatchObject({
      head: '1003 MinAboveMax',
      why: 'Why: Min players 5 is more than max seats 4.',
      fix: 'Fix: Set min players to 4 or less, or set more max seats.',
    });
  });

  test('demo#8 an open from a wallet with too little TON shows C5 with the opener', () => {
    const tonLow = { ok: false, code: 'C5', name: 'WalletTonLow', ton: 30_000_000n, messageTon: 30_000_000n } as const;

    expect(openReaction(tonLow, 'Carol', 'simulated')).toMatchObject({
      why: 'Why: Carol holds 0.03 TON. The open needs 0.04 TON: 0.03 TON for the message and 0.01 TON for the wallet fee.',
    });
  });

  test('demo#8 an open with no reply before its expiry time shows C8 with the expiry time', () => {
    const expiry = START_SECONDS + OPEN_BOUNCE_WINDOW_S;
    const entry = { queryId: 1n, opener: 'Alice', params, result: { ok: false, code: 'C8', name: 'OpenNoReply', expiry } } as const;

    expect(openReaction(entry, 'Alice', 'simulated')).toEqual({
      kind: 'refused',
      head: 'C8 OpenNoReply',
      why: 'Why: The lobby got no reply from the table before the open expired at 12:00:00. The table may stay without its jetton wallet.',
      fix: 'Fix: Open a new table.',
    });
  });

  test('demo#8 a bounced open with no exit code shows the bounce with no code', () => {
    const entry = { queryId: 1n, opener: 'Alice', params, result: { ok: false, exitCode: null, name: 'TableDeployBounced' } } as const;

    expect(openReaction(entry, 'Alice', 'simulated')).toEqual({
      kind: 'refused',
      head: 'TableDeployBounced',
      why: 'Why: The deploy of the table bounced. The backend could not read the exit code of the failed table transaction.',
      fix: 'Fix: Open a new table.',
    });
  });

  test('demo#8 an open that the lobby accepts shows ok', () => {
    const entry = { queryId: 1n, opener: 'Alice', params, result: { ok: true, table: '0:bb' } } as const;

    expect(openReaction(entry, 'Alice', 'simulated')).toEqual({ kind: 'ok' });
  });
});

describe('nextCardsReaction', () => {
  test('demo#8 1702 names the first rank that the shoe no longer holds', () => {
    const shoe = fullShoe(1);
    [5, 18, 31, 44].forEach((value) => {
      shoe[value] = 0;
    });

    expect(nextCardsReaction(refusal(1702, 'NotInShoe'), [2, 5, 8], shoe, 'simulated')).toMatchObject({
      head: '1702 NotInShoe',
      why: 'Why: The shoe holds no card of rank 6.',
    });
  });

  test('demo#8 an accepted SetNextCards shows accepted', () => {
    expect(nextCardsReaction({ ok: true }, [2, 8, 4], fullShoe(1), 'simulated')).toEqual({ kind: 'ok', text: 'accepted' });
  });
});

describe('joinShortAmount', () => {
  test('demo#8 joinShortAmount reads the short amount of 1203', () => {
    const snapshot = createSnapshot();
    const reaction = tableActionReaction(refusal(1203, 'JoinBelowBlind'), { player: 'Carol', action: 'Join' }, snapshot, TABLE);

    expect(joinShortAmount(reaction)).toBe('0.000000001');
  });

  test('demo#8 joinShortAmount gives null for each other code', () => {
    const other = tableActionReaction(refusal(1200, 'AlreadySeated'), { player: 'Carol', action: 'Join' }, createSnapshot(), TABLE);

    expect(joinShortAmount(other)).toBeNull();
    expect(joinShortAmount({ kind: 'ok' })).toBeNull();
    expect(joinShortAmount({ kind: 'sending' })).toBeNull();
  });
});
