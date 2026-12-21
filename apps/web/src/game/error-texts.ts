import type { Mode } from '../chain/types';

/** The why text and the fix text of one code (demo.md *Error texts*). `<slot>` marks a value slot. */
export interface ErrorText {
  readonly code: string;
  readonly name: string;
  readonly why: string;
  readonly fix: string;
}

/** The value of each slot of a text, by slot name, as the page shows it. */
export type SlotValues = Readonly<Partial<Record<string, string>>>;

/** The reaction to a refused action (demo.md *Reactions*, text 4). Each line is as the page shows it. */
export interface RefusedReaction {
  readonly kind: 'refused';
  /** The code and its name, for example `1203 JoinBelowBlind`. The page puts the mark ⚠ before it. */
  readonly head: string;
  readonly why: string;
  readonly fix: string;
}

/** The rows of demo.md *Error texts*, in the order of the spec. */
export const ERROR_TEXTS: readonly ErrorText[] = [
  {
    code: '-1',
    name: 'VersionMismatch',
    why: 'The table has version <tableVersion>. The console has version <consoleVersion>. The console sends no action of a player wallet to a table with a different MAJOR.MINOR.',
    fix: 'Use a table of version <consoleVersion>. Or use a console build of version <tableVersion> for this table.',
  },
  {
    code: '47',
    name: 'BalanceError',
    why: 'The wallet of <player> holds <wallet> DGS. The Deposit asks for <amount> DGS.',
    fix: 'Deposit <wallet> DGS or less. Or press "+100 DGS" for <player> on the lobby page.',
  },
  {
    code: '1000',
    name: 'DeckCount',
    why: 'The deck count is <deckCount>. The lobby accepts 1 to 15.',
    fix: 'Set the deck count to a value from 1 to 15.',
  },
  {
    code: '1001',
    name: 'MinPlayers',
    why: 'Min players is <minPlayers>. The lobby accepts 2 or more.',
    fix: 'Set min players to 2 or more.',
  },
  {
    code: '1002',
    name: 'MaxSeats',
    why: 'Max seats is <maxSeats>. The lobby accepts 10 or fewer.',
    fix: 'Set max seats to 10 or fewer.',
  },
  {
    code: '1003',
    name: 'MinAboveMax',
    why: 'Min players <minPlayers> is more than max seats <maxSeats>.',
    fix: 'Set min players to <maxSeats> or less, or set more max seats.',
  },
  {
    code: '1005',
    name: 'BlindZero',
    why: 'The blind is 0. A bet of 0 is never legal, so the blind must be more than 0.',
    fix: 'Set a blind above 0.',
  },
  {
    code: '1200',
    name: 'AlreadySeated',
    why: '<player> already has seat <place>.',
    fix: 'Press Join on the row of a bench player. To leave the seat, press Leave.',
  },
  { code: '1201', name: 'NotSeated', why: '<player> has no seat at this table.', fix: 'Press Join first.' },
  {
    code: '1202',
    name: 'TableFull',
    why: 'All <maxSeats> seats are in use.',
    fix: 'Wait for a Leave, or open a table with more seats.',
  },
  {
    code: '1203',
    name: 'JoinBelowBlind',
    why: 'The table balance of <player> is <balance> DGS. A Join needs one blind: <blind> DGS.',
    fix: 'Deposit <short> DGS or more, then press Join.',
  },
  {
    code: '1300',
    name: 'NoTurn',
    why: 'No turn waits. The table has <seats> seated players and needs <minPlayers>.',
    fix: 'Join <missing> more players.',
  },
  {
    code: '1301',
    name: 'NotOnTurn',
    why: 'The turn is with <onTurn>, not with <player>.',
    fix: 'Press Shoot or Pass on the on-turn card of <onTurn>.',
  },
  {
    code: '1302',
    name: 'TurnExpired',
    why: 'The turn deadline was <deadline>. The chain time is <time>.',
    fix: 'Wait for the Timeout. Then the next turn starts.',
  },
  {
    code: '1400',
    name: 'BetBelowBlind',
    why: 'The bet is <bet> DGS. The blind is <blind> DGS.',
    fix: 'Set a bet of <blind> DGS or more, for example with Min.',
  },
  {
    code: '1401',
    name: 'BetAbovePot',
    why: 'The bet is <bet> DGS. The pot is <pot> DGS.',
    fix: 'Set a bet of <maxBet> DGS or less, for example with Max.',
  },
  {
    code: '1402',
    name: 'BalanceTooLow',
    why: 'The bet is <bet> DGS. A loss can cost <k>× the bet: <loss> DGS. The balance is <balance> DGS.',
    fix: 'Set a bet of <maxBet> DGS or less, for example with Max. Or deposit <short> DGS.',
  },
  {
    code: '1500',
    name: 'SeatedWithdraw',
    why: '<player> has seat <place>. A seated player cannot withdraw.',
    fix: 'Press Leave, then withdraw.',
  },
  {
    code: '1501',
    name: 'AboveBalance',
    why: 'The Withdraw asks for <amount> DGS. The balance of <player> is <balance> DGS.',
    fix: 'Withdraw <balance> DGS or less.',
  },
  { code: '1702', name: 'NotInShoe', why: 'The shoe holds no card of rank <rank>.', fix: 'Pick a rank that the shoe holds.' },
  {
    code: 'C1',
    name: 'NotAnAmount',
    why: '"<text>" is not a number. A DGS amount is digits with an optional point, for example 2.5.',
    fix: 'Type a number, for example 2.5.',
  },
  { code: 'C2', name: 'NegativeAmount', why: '"<text>" is less than 0.', fix: 'Type an amount of 0 or more.' },
  {
    code: 'C3',
    name: 'TooManyDecimals',
    why: '"<text>" has <decimals> decimals. DGS has 9 decimals.',
    fix: 'Type 9 decimals or fewer.',
  },
  {
    code: 'C4',
    name: 'AmountTooLarge',
    why: '"<text>" is more than the largest amount that a message can carry.',
    fix: 'Type a smaller amount.',
  },
  {
    code: 'C5',
    name: 'WalletTonLow',
    why: '<player> holds <ton> TON. The <action> needs <need> TON: <messageTon> TON for the message and 0.01 TON for the wallet fee.',
    fix: 'Press "+10 TON" for <player> on the lobby page.',
  },
  {
    code: 'C6',
    name: 'StaleScreen',
    why: 'This screen shows round <shown>. The chain is at round <round>, or a Shoot or a Pass of round <shown> waits for its result.',
    fix: 'Read the current screen, then act again.',
  },
  {
    code: 'C7',
    name: 'ZeroAmount',
    why: 'The amount is 0 DGS. The <action> must move an amount greater than 0.',
    fix: 'Type an amount greater than 0.',
  },
  {
    code: 'C8',
    name: 'OpenNoReply',
    why: 'The lobby got no reply from the table before the open expired at <expiry>. The table may stay without its jetton wallet.',
    fix: 'Open a new table.',
  },
];

/** The rows of the testnet codes of demo.md *Error texts*, in the order of the spec. */
export const TESTNET_ERROR_TEXTS: readonly ErrorText[] = [
  {
    code: '-1',
    name: 'BackendVersionMismatch',
    why: 'The backend has version <backendVersion>. The console has version <consoleVersion>. The console sends no action of a player wallet through a backend with a different MAJOR.MINOR.',
    fix: 'Use a backend of version <consoleVersion>. Or use a console build of version <backendVersion>.',
  },
  {
    code: 'R1',
    name: 'RelayRefused',
    why: 'The relay of the backend refused the message: <error>.',
    fix: 'Report it as a defect, with the reason.',
  },
  {
    code: 'R2',
    name: 'BackendUnreachable',
    why: 'The console could not reach the relay of the backend, or the relay gave no answer within 10 s.',
    fix: 'Check that the backend runs and that this browser has a network connection. Then act again.',
  },
  {
    code: 'R3',
    name: 'MessageExpired',
    why: 'The message of the <action> did not reach the chain before it expired at <expiry>. 10 s after that time, the console still had no event and no refusal of it.',
    fix: 'Act again. When this repeats, check that the backend runs.',
  },
  {
    code: 'R4',
    name: 'TableReadFailed',
    why: 'The backend could not read the table from the chain, also after its tries.',
    fix: 'Wait: the console connects again in 10 s. When this repeats, check that the backend runs and that the TON HTTP API answers.',
  },
];

/** The fix text of each code in testnet mode, which has no faucet (demo.md *Error texts*). */
export const TESTNET_FIXES: Readonly<Record<string, string>> = {
  '47': 'Deposit <wallet> DGS or less.',
  C5: 'Send TON to <address>',
};

/** The lines of a bounced open whose exit code the backend could not read (demo.md *Open a table form*). */
export const BOUNCE_NO_CODE_TEXT = {
  why: 'The deploy of the table bounced. The backend could not read the exit code of the failed table transaction.',
  fix: 'Open a new table.',
} as const;

/** The why text and the fix text of a code that no action of the console causes (demo.md *Error texts*). */
export const FALLBACK_TEXT = {
  why: 'No action of the console causes this code.',
  fix: 'Report it as a defect, with the code.',
} as const;

const SLOT = /<(\w+)>/g;

/** Puts the value of each slot in place of `<slot>`. A slot with no value stays as it is. */
export const fillSlots = (template: string, values: SlotValues): string =>
  template.replace(SLOT, (slot, name: string) => values[name] ?? slot);

/**
 * The reaction to a refused action: the code and its name, the why line and the fix line, with the
 * current value in each slot. A code with no row gets the fallback lines. In testnet mode, a code
 * with a fix that names the faucet gets the fix text with no faucet step.
 *
 * @param code - The code, for example `1203` or `C5`.
 * @param name - The name of the code.
 * @param values - The value of each slot.
 * @param mode - The mode of the console.
 */
export const refusedReaction = (code: string, name: string, values: SlotValues, mode: Mode): RefusedReaction => {
  // A testnet code and a code of the first table can share the code -1, so the name picks the row.
  const testnetText = TESTNET_ERROR_TEXTS.find((row) => row.code === code && row.name === name) ?? null;
  const text = testnetText ?? ERROR_TEXTS.find((row) => row.code === code) ?? FALLBACK_TEXT;
  const fix = (mode === 'testnet' ? TESTNET_FIXES[code] : undefined) ?? text.fix;

  return { kind: 'refused', head: `${code} ${name}`, why: `Why: ${fillSlots(text.why, values)}`, fix: `Fix: ${fillSlots(fix, values)}` };
};
