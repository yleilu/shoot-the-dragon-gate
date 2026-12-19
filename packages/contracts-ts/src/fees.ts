// Minimum TON of each message, in nanoton. Copied from contracts/contracts/fees.tolk,
// lobby-handlers.tolk and test-cards.tolk. fees.test.ts checks each value against the Tolk source.
export const MIN_TON_JOIN = 60_000_000n;
export const MIN_TON_LEAVE = 60_000_000n;
export const MIN_TON_SHOOT = 70_000_000n;
export const MIN_TON_PASS = 60_000_000n;
export const MIN_TON_TIMEOUT = 60_000_000n;
export const MIN_TON_INIT_TABLE = 10_000_000n;
export const MIN_TON_WITHDRAW = 10_000_000n;
export const MIN_TON_OPEN_TABLE = 30_000_000n;
export const MIN_TON_SET_NEXT_CARDS = 10_000_000n;

// Console values (demo.md, Terms).
export const DEPOSIT_TON = 100_000_000n;
export const DEPOSIT_FORWARD_TON = 10_000_000n;
export const TIMEOUT_RESERVE = MIN_TON_TIMEOUT + 10_000_000n;
