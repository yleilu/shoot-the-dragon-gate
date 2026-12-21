export const UNIT = 1_000_000_000n;

const DECIMALS = 9;

const DECIMAL_TEXT = /^(\d+)(?:\.(\d{1,9}))?$/;

const parseUnits = (text: string): bigint | null => {
  const match = DECIMAL_TEXT.exec(text);
  if (match === null) {
    return null;
  }
  const [, whole = '', fraction = ''] = match;
  return BigInt(whole) * UNIT + BigInt(fraction.padEnd(DECIMALS, '0'));
};

export const parseDgs = parseUnits;

export const parseTon = parseUnits;

const splitUnits = (units: bigint): { sign: string; whole: bigint; fraction: string } => {
  const magnitude = units < 0n ? -units : units;
  return {
    sign: units < 0n ? '-' : '',
    whole: magnitude / UNIT,
    fraction: (magnitude % UNIT).toString().padStart(DECIMALS, '0'),
  };
};

export const formatDgs = (units: bigint): string => {
  const { sign, whole, fraction } = splitUnits(units);
  const trimmed = fraction.replace(/0+$/, '').padEnd(2, '0');
  return `${sign}${whole}.${trimmed}`;
};

export const formatAmount = (amount: bigint): string => (amount > 0n ? `+${formatDgs(amount)}` : formatDgs(amount));

export const formatTon = (nano: bigint, decimals: number): string => {
  const { sign, whole, fraction } = splitUnits(nano);
  return decimals === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction.slice(0, decimals)}`;
};

const DASH = '—';

/** The DGS text of a balance, or a dash while the console did not read the balance yet. */
export const formatDgsOrDash = (amount: bigint | null): string => (amount === null ? DASH : formatDgs(amount));

/** The TON text of a balance, or a dash while the console did not read the balance yet. */
export const formatTonOrDash = (nano: bigint | null, decimals: number): string => (nano === null ? DASH : formatTon(nano, decimals));

export const formatClock = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(11, 19);

const SHORT_DIGITS = 4;

/**
 * The short form of a raw address for the status bar: the workchain, the first 4 and the last 4 hex
 * digits. A text that is already short stays as it is.
 *
 * @param address - A raw address, such as `0:` and 64 hex digits.
 */
export const shortAddress = (address: string): string => {
  const [workchain, hex] = address.split(':');
  if (workchain === undefined || hex === undefined || hex.length <= SHORT_DIGITS * 2 + 1) {
    return address;
  }

  return `${workchain}:${hex.slice(0, SHORT_DIGITS)}…${hex.slice(-SHORT_DIGITS)}`;
};
