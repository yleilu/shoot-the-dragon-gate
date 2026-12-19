// Reads the text reports of `acton test --coverage --coverage-format text` and merges them.
// CI writes one report for each test file (`docs/specs/testing.md` *Coverage*).
// A report holds one `File: <path>` section for each source file. Each code line starts with
// `<number> <mark> |`. The mark is ✓ for a hit line and ✗ for a missed line. A line with no mark
// is not code. A code line can end with ` branches:<site> <outcome>=<count>; ...`.
// A branch is one outcome kind of one source line. The compiler can make several sites for one
// line (inlined copies), so the check merges the sites of a line. An outcome is hit when any
// site of the line has a count above 0.
// The check judges each game contract separately. The files of a game contract are its contract
// file and each file of its import closure in `contracts/contracts/`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { importClosure } from './source-search';

export interface Ratio {
  readonly hit: number;
  readonly total: number;
}

export interface Coverage {
  readonly lines: Ratio;
  readonly branches: Ratio;
}

/** A game contract and its files, relative to the repository root. */
export interface GameContract {
  readonly name: string;
  readonly files: readonly string[];
}

export interface ContractCoverage {
  readonly name: string;
  readonly coverage: Coverage;
}

/** The game contracts that the coverage check judges (`docs/specs/testing.md` *Coverage*). */
export const GAME_CONTRACT_NAMES = ['GameTable', 'TestGameTable', 'GameLobby'] as const;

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

// The lines of each game-contract file, keyed by the file path relative to the repository root,
// then by the line number.
type FileLines = Map<string, Map<string, LineCoverage>>;

/**
 * Adds the game-contract lines of one text report to `files`. A line or a branch outcome that
 * is already in `files` stays hit when it is hit, and becomes hit when this report hits it.
 */
const mergeReport = (text: string, repoRoot: string, files: FileLines): void => {
  let lines: Map<string, LineCoverage> | null = null;
  let file = '';

  for (const row of text.split('\n')) {
    const header = FILE_HEADER.exec(row);
    if (header?.[1] !== undefined) {
      file = header[1];
      const path = relative(repoRoot, file);
      lines = path.startsWith(GAME_CONTRACTS_DIR) ? (files.get(path) ?? new Map<string, LineCoverage>()) : null;
      if (lines !== null) {
        files.set(path, lines);
      }
      continue;
    }

    const code = CODE_LINE.exec(row);
    if (lines === null || code === null) {
      continue;
    }

    const number = code[1] ?? '';
    const line = lines.get(number) ?? { hit: false, outcomes: new Map<string, boolean>() };
    lines.set(number, line);
    line.hit ||= code[2] === '✓';

    const branchField = BRANCH_FIELD.exec(row)?.[1];
    if (branchField === undefined) {
      continue;
    }

    for (const [, kind = '', count = '0'] of branchField.matchAll(OUTCOME)) {
      if (!KNOWN_KINDS.has(kind)) {
        throw new Error(`Unknown branch outcome kind "${kind}" in ${file}:${number}`);
      }
      line.outcomes.set(kind, (line.outcomes.get(kind) ?? false) || Number(count) > 0);
    }
  }
};

const mergeReports = (texts: readonly string[], repoRoot: string): FileLines => {
  const files: FileLines = new Map();
  for (const text of texts) {
    mergeReport(text, repoRoot, files);
  }
  return files;
};

const coverageOf = (records: readonly LineCoverage[]): Coverage => {
  const outcomes = records.flatMap((line) => [...line.outcomes.values()]);
  return {
    lines: { hit: records.filter((line) => line.hit).length, total: records.length },
    branches: { hit: outcomes.filter(Boolean).length, total: outcomes.length }
  };
};

/**
 * Merges text reports and counts the lines and the branches of all game-contract files.
 * A game-contract file is a file in `contracts/contracts/`. The copied jetton is not one.
 * A line, or a branch outcome of a line, counts as hit when at least one report hits it.
 *
 * @param texts - The text reports of Acton, one for each coverage run.
 * @param repoRoot - The absolute path of the repository root. The reports hold absolute paths.
 * @returns The hit lines and the hit branch outcomes, with their totals.
 */
export const readMergedCoverage = (texts: readonly string[], repoRoot: string): Coverage =>
  coverageOf([...mergeReports(texts, repoRoot).values()].flatMap((lines) => [...lines.values()]));

/**
 * Lists the files of a game contract: the contract file and each file of its import closure in
 * `contracts/contracts/`. A file outside that folder counts in no contract.
 * @throws When `importClosure` throws.
 *
 * @param repoRoot - The absolute path of the repository root.
 * @param name - The contract name, for example `GameTable`.
 * @returns The paths relative to `repoRoot`, the contract file first.
 */
export const gameContractFiles = (repoRoot: string, name: string): string[] =>
  importClosure(join(repoRoot, GAME_CONTRACTS_DIR, `${name}.tolk`))
    .map((file) => relative(repoRoot, file))
    .filter((file) => file.startsWith(GAME_CONTRACTS_DIR));

/**
 * Merges text reports and counts the lines and the branches of each game contract separately.
 * A shared module counts in each contract that lists it, with its merged coverage.
 *
 * @param texts - The text reports of Acton, one for each coverage run.
 * @param repoRoot - The absolute path of the repository root. The reports hold absolute paths.
 * @param contracts - The game contracts and their files (`gameContractFiles`).
 * @returns The coverage of each contract, in the order of `contracts`.
 */
export const readContractCoverage = (
  texts: readonly string[],
  repoRoot: string,
  contracts: readonly GameContract[]
): ContractCoverage[] => {
  const files = mergeReports(texts, repoRoot);
  return contracts.map(({ name, files: names }) => ({
    name,
    coverage: coverageOf(names.flatMap((path) => [...(files.get(path)?.values() ?? [])]))
  }));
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

/**
 * Judges the coverage of each game contract against testing intent 5.
 *
 * @param results - The result of `readContractCoverage`.
 * @returns One message for each violation, with the contract name first. An empty list means the check passes.
 */
export const checkContractCoverage = (results: readonly ContractCoverage[]): string[] =>
  results.flatMap(({ name, coverage }) => checkCoverage(coverage).map((message) => `${name}: ${message}`));

const summary = (ratio: Ratio): string => `${ratio.hit}/${ratio.total} (${percent(ratio).toFixed(2)}%)`;

/**
 * Writes the line coverage and the branch coverage of each game contract for the log of the CI run.
 *
 * @param results - The result of `readContractCoverage`.
 * @returns One line for each contract.
 */
export const contractCoverageLog = (results: readonly ContractCoverage[]): string[] =>
  results.map(({ name, coverage }) => `${name}: lines ${summary(coverage.lines)}, branches ${summary(coverage.branches)}`);

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: coverage-check <report.txt | report-dir>...');
    process.exit(2);
  }

  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  let merged: Coverage;
  let results: ContractCoverage[];
  try {
    const paths = reportPaths(args);
    if (paths.length === 0) {
      throw new Error(`No text report in ${args.join(', ')}`);
    }
    console.log(`Merging ${paths.length} report(s)`);
    const texts = paths.map((path) => readFileSync(path, 'utf8'));
    merged = readMergedCoverage(texts, repoRoot);
    const contracts = GAME_CONTRACT_NAMES.map((name) => ({ name, files: gameContractFiles(repoRoot, name) }));
    results = readContractCoverage(texts, repoRoot, contracts);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  console.log(`All game contracts: lines ${summary(merged.lines)}, branches ${summary(merged.branches)}`);
  for (const line of contractCoverageLog(results)) {
    console.log(line);
  }
  const messages = checkContractCoverage(results);
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
