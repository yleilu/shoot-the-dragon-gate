import { isReady } from '../chain/ready';
import type { ActionResult, ChainSnapshot, ConsoleRefusal, Mode, OpenLogEntry, PlayerResult, ReadyTableView, TableView } from '../chain/types';
import type { AmountRefusal } from './amount-text';
import { maxBet } from './bet';
import { RANK_NAMES, rankOf } from './cards';
import { BOUNCE_NO_CODE_TEXT, refusedReaction } from './error-texts';
import type { RefusedReaction, SlotValues } from './error-texts';
import { formatClock, formatDgs } from './format';
import { WALLET_FEE_RESERVE } from './wallet-fee';

/**
 * The reaction next to a control (demo.md *Reactions*). `text` replaces "ok", for example "accepted".
 */
export type Reaction = { readonly kind: 'sending' } | { readonly kind: 'ok'; readonly text?: string } | RefusedReaction;

/** The actions of a player row, with the names that the why texts show. */
export type TableAction = 'Deposit' | 'Withdraw' | 'Join' | 'Leave' | 'Shoot' | 'Pass';

export interface TableActionInput {
  readonly player: string;
  readonly action: TableAction;
  /** The amount of a Deposit or a Withdraw. */
  readonly amount?: bigint;
  /** The bet amount of a Shoot. */
  readonly bet?: bigint;
  /** The player balance at the press of a Deposit or a Withdraw: the "before" of the ok text. */
  readonly before?: bigint;
}

/** The ok text of a Deposit or a Withdraw: the player balance at the press and after the result (demo.md *Move DGS popover*, part 7). */
export const moveOkText = (before: bigint, after: bigint): string => `ok · Table ${formatDgs(before)} → ${formatDgs(after)} DGS`;

const SENDING: Reaction = { kind: 'sending' };

/** The reaction while the message of an action waits for its result. */
export const sendingReaction = (): Reaction => SENDING;

// A TON amount has 9 decimals, as a DGS amount, so it shows in the same format.
const formatTon = formatDgs;

const positive = (amount: bigint): bigint => (amount > 0n ? amount : 0n);

const consoleSlots = (refusal: ConsoleRefusal): SlotValues => {
  switch (refusal.code) {
    case '-1':
      if (refusal.name === 'VersionMismatch') {
        return { tableVersion: refusal.tableVersion, consoleVersion: refusal.consoleVersion };
      }
      return { backendVersion: refusal.backendVersion, consoleVersion: refusal.consoleVersion };
    case 'C5':
      return {
        ton: formatTon(refusal.ton),
        messageTon: formatTon(refusal.messageTon),
        need: formatTon(refusal.messageTon + WALLET_FEE_RESERVE),
        address: refusal.address,
      };
    case 'C6':
      return { shown: refusal.shown.toString(), round: refusal.round.toString() };
    case 'R1':
      return { error: refusal.error };
    case 'R2':
      return {};
    case 'R3':
      return { expiry: formatClock(refusal.expiry) };
  }
};

/** The slots of the turn on the chain: the player on turn, the max bet, `<k>` and the times. */
const turnSlots = (snapshot: ChainSnapshot, table: TableView, bet: bigint): SlotValues => {
  const { turn, pot, balances } = table;
  const time = formatClock(snapshot.chainTime);
  if (turn === null) {
    return { onTurn: 'nobody', time };
  }
  const onTurn = snapshot.players.find(({ name }) => name === turn.player);
  const balance = onTurn === undefined ? 0n : (balances.get(onTurn.address) ?? 0n);
  const equalGates = rankOf(turn.gate1) === rankOf(turn.gate2);
  const k = equalGates ? 3n : 2n;

  return {
    onTurn: turn.player,
    maxBet: formatDgs(maxBet(pot, balance, equalGates)),
    k: k.toString(),
    loss: formatDgs(k * bet),
    deadline: formatClock(turn.deadline),
    time,
  };
};

/** The value of each slot of *Error texts* for an action of a player row, from the state after the result. */
const tableSlots = (input: TableActionInput, snapshot: ChainSnapshot, table: ReadyTableView, code: string): SlotValues => {
  const { player, action, amount = 0n, bet = 0n } = input;
  const { config, seats, pot, balances } = table;
  const wallet = snapshot.players.find(({ name }) => name === player);
  const balance = wallet === undefined ? 0n : (balances.get(wallet.address) ?? 0n);
  const place = seats.findIndex((seat) => seat.player === player) + 1;
  const turn = turnSlots(snapshot, table, bet);
  const equalGates = table.turn !== null && rankOf(table.turn.gate1) === rankOf(table.turn.gate2);
  const loss = (equalGates ? 3n : 2n) * bet;
  // `<short>` is the amount that is missing, as the row of the code sets it.
  const short = code === '1402' ? loss - balance : config.blind - balance;

  return {
    ...turn,
    player,
    action,
    balance: formatDgs(balance),
    wallet: wallet === undefined || wallet.dgs === null ? '0.00' : formatDgs(wallet.dgs),
    amount: formatDgs(amount),
    short: formatDgs(positive(short)),
    blind: formatDgs(config.blind),
    pot: formatDgs(pot),
    bet: formatDgs(bet),
    seats: String(seats.length),
    place: String(place),
    missing: String(Math.max(0, config.minPlayers - seats.length)),
    deckCount: String(config.deckCount),
    minPlayers: String(config.minPlayers),
    maxSeats: String(config.maxSeats),
  };
};

const codeOf = (result: Exclude<PlayerResult, { ok: true }>): string => ('exitCode' in result ? String(result.exitCode) : result.code);

/**
 * The reaction to the result of an action of a player row or of the on-turn card. The values in
 * the slots come from the snapshot after the result: a refused message changes nothing.
 *
 * @param result - The result of the action.
 * @param input - The player, the action and its amount or bet.
 * @param snapshot - The snapshot after the result.
 * @param tableAddress - The raw address of the table.
 */
export const tableActionReaction = (
  result: PlayerResult,
  input: TableActionInput,
  snapshot: ChainSnapshot,
  tableAddress: string,
): Reaction => {
  const table = snapshot.tables.find(({ address }) => address === tableAddress);
  if (result.ok) {
    const wallet = snapshot.players.find(({ name }) => name === input.player);
    if (input.before === undefined || table === undefined || wallet === undefined) {
      return { kind: 'ok' };
    }

    return { kind: 'ok', text: moveOkText(input.before, table.balances.get(wallet.address) ?? 0n) };
  }
  const code = codeOf(result);
  const slots = table === undefined || !isReady(table) ? { player: input.player, action: input.action } : tableSlots(input, snapshot, table, code);

  return refusedReaction(code, result.name, 'exitCode' in result ? slots : { ...slots, ...consoleSlots(result) }, snapshot.mode);
};

const JOIN_SHORT_FIX = /^Fix: Deposit (.+) DGS or more, then press Join\.$/;

/**
 * The value of the slot `<short>` of a reaction with the code `1203`, read from its fix line, so
 * that the fix button and the fix line show the same amount. It gives `null` for each other reaction.
 *
 * @param reaction - The reaction of a row.
 */
export const joinShortAmount = (reaction: Reaction): string | null => {
  if (reaction.kind !== 'refused' || !reaction.head.startsWith('1203 ')) {
    return null;
  }

  return JOIN_SHORT_FIX.exec(reaction.fix)?.[1] ?? null;
};

/**
 * The reaction to an amount text that no message can carry (demo.md *Console refusals*, kind 1).
 *
 * @param refusal - The refusal of `checkAmountText`.
 * @param action - The name of the action of the field.
 * @param mode - The mode of the console.
 */
export const amountReaction = (refusal: AmountRefusal, action: string, mode: Mode): RefusedReaction =>
  refusedReaction(
    refusal.code,
    refusal.name,
    {
      text: refusal.text,
      decimals: refusal.code === 'C3' ? String(refusal.decimals) : undefined,
      action,
    },
    mode,
  );

/**
 * The reaction to an open of the Open a table form: ok, a refusal of the lobby with the values of
 * the form, `C8 OpenNoReply` with the expiry time, or a console refusal of the wallet TON.
 *
 * @param sent - The log entry of the open, or the console refusal.
 * @param opener - The player name of the opener.
 * @param mode - The mode of the console.
 */
export const openReaction = (sent: OpenLogEntry | ConsoleRefusal, opener: string, mode: Mode): Reaction => {
  if (!('result' in sent)) {
    return refusedReaction(sent.code, sent.name, { ...consoleSlots(sent), action: 'open', player: opener }, mode);
  }
  const { result, params } = sent;
  if (result.ok) {
    return { kind: 'ok' };
  }
  if ('code' in result) {
    return refusedReaction(result.code, result.name, { expiry: formatClock(result.expiry), action: 'open' }, mode);
  }
  if (result.exitCode === null) {
    return { kind: 'refused', head: result.name, why: `Why: ${BOUNCE_NO_CODE_TEXT.why}`, fix: `Fix: ${BOUNCE_NO_CODE_TEXT.fix}` };
  }

  return refusedReaction(
    String(result.exitCode),
    result.name,
    {
      player: opener,
      deckCount: String(params.deckCount),
      minPlayers: String(params.minPlayers),
      maxSeats: String(params.maxSeats),
    },
    mode,
  );
};

/** The first rank of `ranks` that the shoe copy no longer holds, with the earlier ranks of the list counted as removed. */
const missingRank = (ranks: readonly number[], shoeCopy: readonly number[]): number | null => {
  const left = [...shoeCopy];
  const found = ranks.find((rank) => {
    const value = [0, 1, 2, 3].map((suit) => rank + 13 * suit).find((candidate) => (left[candidate] ?? 0) > 0);
    if (value === undefined) {
      return true;
    }
    left[value] = (left[value] ?? 0) - 1;

    return false;
  });

  return found ?? null;
};

/**
 * The message result of the next cards control: "accepted", or the reaction to the refusal.
 *
 * @param result - The result of the `SetNextCards`.
 * @param ranks - The ranks (A = 0) that the popover sent, in the order of the draws.
 * @param shoeCopy - The shoe copy after the result.
 * @param mode - The mode of the console.
 */
export const nextCardsReaction = (result: ActionResult, ranks: readonly number[], shoeCopy: readonly number[], mode: Mode): Reaction => {
  if (result.ok) {
    return { kind: 'ok', text: 'accepted' };
  }
  const rank = missingRank(ranks, shoeCopy);

  return refusedReaction(String(result.exitCode), result.name, { rank: rank === null ? undefined : RANK_NAMES[rank] }, mode);
};
