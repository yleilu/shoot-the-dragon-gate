import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export interface SpecIntents {
  readonly spec: string;
  readonly ids: readonly string[];
}

/**
 * Reads the numbered items of the `### Intent` block of a spec.
 *
 * @param specPath - Path of the spec file.
 * @throws When the spec has no `### Intent` heading, or the block has no numbered item.
 * @returns The spec name (file name with no folder and no `.md`) and one `<spec>#<n>` id per item.
 */
export const readIntents = (specPath: string): SpecIntents => {
  const spec = basename(specPath, '.md');
  const lines = readFileSync(specPath, 'utf8').split('\n');
  const start = lines.findIndex((line) => line.trim() === '### Intent');
  if (start === -1) {
    throw new Error(`Spec ${specPath} has no \`### Intent\` heading`);
  }

  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,6}\s/.test(line));
  const block = end === -1 ? rest : rest.slice(0, end);
  const ids = block
    .map((line) => /^(\d+)\.\s/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => `${spec}#${match[1]}`);

  if (ids.length === 0) {
    throw new Error(`Spec ${specPath} has no numbered item in its Intent block`);
  }

  return { spec, ids };
};
