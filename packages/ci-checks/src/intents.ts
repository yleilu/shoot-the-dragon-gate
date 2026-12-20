import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export interface SpecIntents {
  readonly spec: string;
  readonly ids: readonly string[];
}

/**
 * Reads the numbered items of the `### Intent` block of a spec. A line inside a code fence never ends the block and never counts.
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

  const ids: string[] = [];
  let fence: string | undefined;
  for (const line of lines.slice(start + 1)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== undefined) {
      if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) {
        fence = undefined;
      }
      continue;
    }
    if (marker !== undefined) {
      fence = marker;
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      break;
    }
    const match = /^(\d+)\.\s/.exec(line);
    if (match !== null) {
      ids.push(`${spec}#${match[1]}`);
    }
  }

  if (ids.length === 0) {
    throw new Error(`Spec ${specPath} has no numbered item in its Intent block`);
  }

  return { spec, ids };
};
