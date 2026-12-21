import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SPEC = join(import.meta.dir, '../../../docs/specs/demo.md');

/**
 * The cells of each body row of the first table after the heading `### <section>` of demo.md. With
 * `after`, the first table after that text inside the section.
 */
export const specTableRows = (section: string, after?: string): readonly (readonly string[])[] => {
  const text = readFileSync(SPEC, 'utf8');
  const heading = text.indexOf(`### ${section}\n`);
  if (heading === -1) {
    throw new Error(`demo.md has no section ${section}`);
  }
  const start = after === undefined ? heading : text.indexOf(after, heading);
  if (start === -1) {
    throw new Error(`The section ${section} of demo.md has no text ${after}`);
  }
  const lines = text.slice(start).split('\n');
  const first = lines.findIndex((line) => line.startsWith('|'));
  const end = lines.findIndex((line, index) => index > first && !line.startsWith('|'));

  return lines
    .slice(first + 2, end)
    .map((line) => line.slice(1, -1).split(' | ').map((cell) => cell.trim()));
};

/** A spec cell as the page shows it: no code marks, and no quotes around the whole cell. */
export const plainCell = (cell: string): string => cell.replaceAll('`', '').replace(/^"(.*)"$/, '$1');
