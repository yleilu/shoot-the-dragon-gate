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

export const formatClock = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(11, 19);
