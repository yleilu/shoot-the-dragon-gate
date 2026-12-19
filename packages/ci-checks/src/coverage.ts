// Reads the text reports of `acton test --coverage --coverage-format text` and merges them.
// CI writes one report for each test file (`docs/specs/testing.md` *Coverage*).
// A report holds one `File: <path>` section for each source file. Each code line starts with
// `<number> <mark> |`. The mark is ✓ for a hit line and ✗ for a missed line. A line with no mark
// is not code. A code line can end with ` branches:<site> <outcome>=<count>; ...`.
// A branch is one outcome kind of one source line. The compiler can make several sites for one
// line (inlined copies), so the check merges the sites of a line. An outcome is hit when any
// site of the line has a count above 0.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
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

/** The coverage of one source line: whether it is hit, and whether each branch outcome kind is hit. */
interface LineCoverage {
  hit: boolean;
  readonly outcomes: Map<string, boolean>;
}

/**
 * Adds the game-contract lines of one text report to `lines`. A line or a branch outcome that
 * is already in `lines` stays hit when it is hit, and becomes hit when this report hits it.
 */
const mergeReport = (text: string, repoRoot: string, lines: Map<string, LineCoverage>): void => {
  let counting = false;
  let file = '';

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

    const key = `${file}:${code[1] ?? ''}`;
    const line = lines.get(key) ?? { hit: false, outcomes: new Map<string, boolean>() };
    lines.set(key, line);
    line.hit ||= code[2] === '✓';

    const branchField = BRANCH_FIELD.exec(row)?.[1];
    if (branchField === undefined) {
      continue;
    }

    for (const [, kind = '', count = '0'] of branchField.matchAll(OUTCOME)) {
      if (!KNOWN_KINDS.has(kind)) {
        throw new Error(`Unknown branch outcome kind "${kind}" in ${key}`);
      }
      line.outcomes.set(kind, (line.outcomes.get(kind) ?? false) || Number(count) > 0);
    }
  }
};

/**
 * Merges text reports and counts the lines and the branches of the game contracts.
 * A game contract is a file in `contracts/contracts/`. The copied jetton is not one.
 * A line, or a branch outcome of a line, counts as hit when at least one report hits it.
 *
 * @param texts - The text reports of Acton, one for each coverage run.
 * @param repoRoot - The absolute path of the repository root. The reports hold absolute paths.
 * @returns The hit lines and the hit branch outcomes, with their totals.
 */
export const readMergedCoverage = (texts: readonly string[], repoRoot: string): Coverage => {
  const lines = new Map<string, LineCoverage>();
  for (const text of texts) {
    mergeReport(text, repoRoot, lines);
  }

  const records = [...lines.values()];
  const outcomes = records.flatMap((line) => [...line.outcomes.values()]);
  return {
    lines: { hit: records.filter((line) => line.hit).length, total: records.length },
    branches: { hit: outcomes.filter(Boolean).length, total: outcomes.length }
  };
};

/**
 * Counts the lines and the branches of the game contracts in one text report.
 *
 * @param text - The text report of Acton.
 * @param repoRoot - The absolute path of the repository root. The report holds absolute paths.
 * @returns The hit lines and the hit branch outcomes, with their totals.
 */
export const readCoverage = (text: string, repoRoot: string): Coverage => readMergedCoverage([text], repoRoot);

/**
 * Expands the arguments of the CLI into report paths. A directory gives each `.txt` file in it.
 *
 * @param args - Paths of text reports or of directories that hold them.
 * @returns The report paths, in a sorted order for each directory.
 */
export const reportPaths = (args: readonly string[]): string[] =>
  args.flatMap((arg) =>
    statSync(arg).isDirectory()
      ? readdirSync(arg)
          .filter((name) => name.endsWith('.txt'))
          .sort()
          .map((name) => join(arg, name))
      : [arg]
  );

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
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: coverage-check <report.txt | report-dir>...');
    process.exit(2);
  }

  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  let coverage: Coverage;
  try {
    const paths = reportPaths(args);
    if (paths.length === 0) {
      throw new Error(`No text report in ${args.join(', ')}`);
    }
    console.log(`Merging ${paths.length} report(s)`);
    coverage = readMergedCoverage(
      paths.map((path) => readFileSync(path, 'utf8')),
      repoRoot
    );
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
