// Reads the text report of `acton test --coverage --coverage-format text`.
// A report holds one `File: <path>` section for each source file. Each code line starts with
// `<number> <mark> |`. The mark is ✓ for a hit line and ✗ for a missed line. A line with no mark
// is not code. A code line can end with ` branches:<site> <outcome>=<count>; ...`.
// A branch is one outcome kind of one source line. The compiler can make several sites for one
// line (inlined copies), so the check merges the sites of a line. An outcome is hit when any
// site of the line has a count above 0.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Ratio {
  readonly hit: number;
  readonly total: number;
}

export interface Coverage {
  readonly lines: Ratio;
  readonly branches: Ratio;
}

const GAME_CONTRACTS_DIR = 'contracts/contracts/';
const MIN_LINE_PERCENT = 100;
const MIN_BRANCH_PERCENT = 90;

const FILE_HEADER = /^File: (.+)$/;
const CODE_LINE = /^\s*(\d+) ([✓✗]) \|/;
const BRANCH_FIELD = / branches:(.*)$/;
const OUTCOME = /\b(\w+)=(\d+)/g;
const KNOWN_KINDS = new Set(['true', 'false', 'throw', 'continue']);

/**
 * Counts the lines and the branches of the game contracts in a text report.
 * A game contract is a file in `contracts/contracts/`. The copied jetton is not one.
 *
 * @param text - The text report of Acton.
 * @param repoRoot - The absolute path of the repository root. The report holds absolute paths.
 * @returns The hit lines and the hit branch outcomes, with their totals.
 */
export const readCoverage = (text: string, repoRoot: string): Coverage => {
  let counting = false;
  let file = '';
  let linesHit = 0;
  let linesTotal = 0;
  let branchesHit = 0;
  let branchesTotal = 0;

  for (const row of text.split('\n')) {
    const header = FILE_HEADER.exec(row);
    if (header?.[1] !== undefined) {
      file = header[1];
      counting = relative(repoRoot, file).startsWith(GAME_CONTRACTS_DIR);
      continue;
    }

    const code = CODE_LINE.exec(row);
    if (!counting || code === null) {
      continue;
    }

    linesTotal += 1;
    if (code[2] === '✓') {
      linesHit += 1;
    }

    const branchField = BRANCH_FIELD.exec(row)?.[1];
    if (branchField === undefined) {
      continue;
    }

    const hitByKind = new Map<string, boolean>();
    for (const [, kind = '', count = '0'] of branchField.matchAll(OUTCOME)) {
      if (!KNOWN_KINDS.has(kind)) {
        throw new Error(`Unknown branch outcome kind "${kind}" in ${file}:${code[1] ?? ''}`);
      }
      hitByKind.set(kind, (hitByKind.get(kind) ?? false) || Number(count) > 0);
    }

    branchesTotal += hitByKind.size;
    branchesHit += [...hitByKind.values()].filter(Boolean).length;
  }

  return {
    lines: { hit: linesHit, total: linesTotal },
    branches: { hit: branchesHit, total: branchesTotal }
  };
};

const percent = (ratio: Ratio): number => (ratio.total === 0 ? 100 : (ratio.hit / ratio.total) * 100);

/**
 * Judges coverage against testing intent 5.
 *
 * @param coverage - The result of `readCoverage`.
 * @returns One message for each violation. An empty list means the check passes.
 */
export const checkCoverage = (coverage: Coverage): string[] => [
  ...(coverage.lines.total === 0 ? ['The report holds no line of a game contract'] : []),
  ...(coverage.lines.total > 0 && coverage.branches.total === 0
    ? ['The report holds no branch of a game contract']
    : []),
  ...(percent(coverage.lines) < MIN_LINE_PERCENT
    ? [`Line coverage is ${percent(coverage.lines).toFixed(1)}%, below ${MIN_LINE_PERCENT}%`]
    : []),
  ...(percent(coverage.branches) < MIN_BRANCH_PERCENT
    ? [`Branch coverage is ${percent(coverage.branches).toFixed(1)}%, below ${MIN_BRANCH_PERCENT}%`]
    : [])
];

if (import.meta.main) {
  const reportPath = process.argv[2];
  if (reportPath === undefined) {
    console.error('Usage: coverage-check <coverage.txt>');
    process.exit(2);
  }

  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  let coverage: Coverage;
  try {
    coverage = readCoverage(readFileSync(reportPath, 'utf8'), repoRoot);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  const summary = (ratio: Ratio): string => `${ratio.hit}/${ratio.total} (${percent(ratio).toFixed(2)}%)`;
  console.log(`Lines: ${summary(coverage.lines)}, branches: ${summary(coverage.branches)}`);
  const messages = checkCoverage(coverage);
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
