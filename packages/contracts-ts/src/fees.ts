// Gas constants and message sizes, copied from contracts/contracts/fees.tolk, lobby-handlers.tolk
// and test-cards.tolk. fees.test.ts checks each value against the Tolk source. The functions
// below compute each minimum TON as the Tolk functions of fees.tolk do (contracts/table.md, Gas and fees).

// From fees.tolk.
export const GAS_JOIN = 506_000n;
export const GAS_LEAVE = 514_000n;
export const GAS_SHOOT = 604_000n;
export const GAS_PASS = 529_000n;
export const GAS_TIMEOUT = 513_000n;
export const GAS_WITHDRAW = 58_000n;
export const GAS_INIT_TABLE = 26_000n;
export const GAS_MASTER_STEP = 4_000n;
export const GAS_REPLY_STEP = 20_000n;
export const GAS_READY_STEP = 17_000n;
export const GAS_TABLE_WALLET_STEP = 7_000n;
export const GAS_RECEIVER_WALLET_STEP = 6_000n;
export const REQUEST_WALLET_BITS = 364n;
export const REQUEST_WALLET_CELLS = 1n;
export const RESPONSE_WALLET_BITS = 364n;
export const RESPONSE_WALLET_CELLS = 1n;
export const TABLE_WALLET_SET_BITS = 0n;
export const TABLE_WALLET_SET_CELLS = 0n;
export const TABLE_READY_BITS = 0n;
export const TABLE_READY_CELLS = 0n;
export const TABLE_OPENED_BITS = 694n;
export const TABLE_OPENED_CELLS = 1n;
export const ASK_TO_TRANSFER_BITS = 648n;
export const ASK_TO_TRANSFER_CELLS = 1n;
export const INTERNAL_TRANSFER_BITS = 6_510n;
export const INTERNAL_TRANSFER_CELLS = 12n;

// From lobby-handlers.tolk.
export const GAS_OPEN_TABLE = 71_000n;
export const DEPLOY_MESSAGE_BITS = 56_000n;
export const DEPLOY_MESSAGE_CELLS = 115n;

// From test-cards.tolk.
export const GAS_SET_NEXT_CARDS = 43_000n;

// Console values (demo.md, Terms).
export const DEPOSIT_TON = 100_000_000n;
export const DEPOSIT_FORWARD_TON = 10_000_000n;

/** The gas prices of config parameter 21. `gasPrice` is in 1/65536 nanoton for each gas unit. */
export interface GasPrices {
  readonly flatGasLimit: bigint;
  readonly flatGasPrice: bigint;
  readonly gasPrice: bigint;
}

/** The forward prices of config parameter 25. Each price is in 1/65536 nanoton, except `lumpPrice`. */
export interface ForwardPrices {
  readonly lumpPrice: bigint;
  readonly bitPrice: bigint;
  readonly cellPrice: bigint;
}

export interface FeePrices {
  readonly gas: GasPrices;
  readonly forward: ForwardPrices;
}

export type FeeMessage =
  | 'Join'
  | 'Leave'
  | 'Shoot'
  | 'Pass'
  | 'Timeout'
  | 'Withdraw'
  | 'InitTable'
  | 'SetNextCards'
  | 'OpenTable';

const divCeil = (value: bigint, divisor: bigint): bigint => (value + divisor - 1n) / divisor;

/** The gas fee of `gas`, rounded as the TVM instruction GETGASFEE does. */
export const gasFee = (prices: GasPrices, gas: bigint): bigint =>
  gas <= prices.flatGasLimit
    ? prices.flatGasPrice
    : prices.flatGasPrice + divCeil((gas - prices.flatGasLimit) * prices.gasPrice, 65_536n);

/** The forward fee of a message with `bits` and `cells` (less the root cell), as GETFORWARDFEE rounds it. */
export const forwardFee = (prices: ForwardPrices, bits: bigint, cells: bigint): bigint =>
  prices.lumpPrice + divCeil(bits * prices.bitPrice + cells * prices.cellPrice, 65_536n);

// The fee times the safety factor 1.5, rounded up to 1 nanoton.
const withSafetyFactor = (fee: bigint): bigint => divCeil(fee * 3n, 2n);

const minTonWithdraw = ({ gas, forward }: FeePrices): bigint =>
  withSafetyFactor(
    gasFee(gas, GAS_WITHDRAW) +
      forwardFee(forward, ASK_TO_TRANSFER_BITS, ASK_TO_TRANSFER_CELLS) +
      gasFee(gas, GAS_TABLE_WALLET_STEP) +
      forwardFee(forward, INTERNAL_TRANSFER_BITS, INTERNAL_TRANSFER_CELLS) +
      gasFee(gas, GAS_RECEIVER_WALLET_STEP),
  );

const minTonInitTable = ({ gas, forward }: FeePrices): bigint =>
  withSafetyFactor(
    gasFee(gas, GAS_INIT_TABLE) +
      forwardFee(forward, REQUEST_WALLET_BITS, REQUEST_WALLET_CELLS) +
      gasFee(gas, GAS_MASTER_STEP) +
      forwardFee(forward, RESPONSE_WALLET_BITS, RESPONSE_WALLET_CELLS) +
      gasFee(gas, GAS_REPLY_STEP) +
      forwardFee(forward, TABLE_WALLET_SET_BITS, TABLE_WALLET_SET_CELLS) +
      forwardFee(forward, TABLE_READY_BITS, TABLE_READY_CELLS) +
      gasFee(gas, GAS_READY_STEP) +
      forwardFee(forward, TABLE_OPENED_BITS, TABLE_OPENED_CELLS),
  );

// The lobby step and the deploy message have the factor 1.5. The InitTable minimum has it already.
const minTonOpenTable = (prices: FeePrices): bigint =>
  withSafetyFactor(
    gasFee(prices.gas, GAS_OPEN_TABLE) + forwardFee(prices.forward, DEPLOY_MESSAGE_BITS, DEPLOY_MESSAGE_CELLS),
  ) + minTonInitTable(prices);

const turnGas = {
  Join: GAS_JOIN,
  Leave: GAS_LEAVE,
  Shoot: GAS_SHOOT,
  Pass: GAS_PASS,
  Timeout: GAS_TIMEOUT,
  SetNextCards: GAS_SET_NEXT_CARDS,
} as const;

/** The minimum TON of `message` at `prices`, in nanoton (contracts/table.md, Gas and fees). */
export const minTon = (message: FeeMessage, prices: FeePrices): bigint => {
  switch (message) {
    case 'Withdraw':
      return minTonWithdraw(prices);
    case 'InitTable':
      return minTonInitTable(prices);
    case 'OpenTable':
      return minTonOpenTable(prices);
    default:
      return withSafetyFactor(gasFee(prices.gas, turnGas[message]));
  }
};

/** The TON that the console puts in a Timeout message: the minimum plus 10000000 nanoton (demo.md, Terms). */
export const timeoutReserve = (prices: FeePrices): bigint => minTon('Timeout', prices) + 10_000_000n;
