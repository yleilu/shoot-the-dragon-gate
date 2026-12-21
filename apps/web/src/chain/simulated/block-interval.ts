/** The block interval of the page when the URL has no `?blockMs=` (demo.md *Blocks*, Block interval rule 2). */
export const DEFAULT_BLOCK_MS = 400;

const MAX_BLOCK_MS = 10000;

/** The error of a `?blockMs=` value that is not a whole number from 0 to 10000. It stops the start. */
export class BlockIntervalInvalid extends Error {
  constructor(text: string) {
    super(`?blockMs=${text} is not a whole number from 0 to ${MAX_BLOCK_MS}`);
    this.name = 'BlockIntervalInvalid';
  }
}

/**
 * Reads the block interval in milliseconds from the text of `?blockMs=`.
 *
 * @param text - The parameter text, or `null` when the URL has no parameter.
 * @returns The interval: 400 for `null`, else the whole number from 0 to 10000.
 * @throws BlockIntervalInvalid when the text is any other text.
 */
export const parseBlockInterval = (text: string | null): number => {
  if (text === null) {
    return DEFAULT_BLOCK_MS;
  }
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!(value <= MAX_BLOCK_MS)) {
    throw new BlockIntervalInvalid(text);
  }

  return value;
};
