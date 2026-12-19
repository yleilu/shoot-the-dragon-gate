// Runs `acton test --coverage` one time for each test file in `contracts/tests/`
// (`docs/specs/testing.md` *Coverage*). Each run writes its own text report to
// `contracts/build/coverage/`. `coverage-check` merges the reports.
// The runs leave out the invariant fuzz tests: under coverage they need more memory than the CI
// runner has. The runs select files in `contracts/tests/` only and set no `--exclude`, so the
// `jetton/**` exclusion of `Acton.toml` stays and no test in `contracts/jetton/` runs.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CoverageRun {
  /** The test file, relative to the contracts folder. */
  readonly testFile: string;
  /** The text report of the run, relative to the contracts folder. */
  readonly report: string;
}

const TESTS_DIR = 'tests';
const REPORT_DIR = 'build/coverage';
const TEST_FILE = /\.test\.tolk$/;
const FUZZ_TEST_FILE = /^invariants.*\.test\.tolk$/;

/**
 * Makes one coverage run for each test file name, except the invariant fuzz tests.
 *
 * @param names - The entry names of `contracts/tests/`.
 * @returns The runs, sorted by test file.
 */
export const coverageRuns = (names: readonly string[]): CoverageRun[] =>
  names
    .filter((name) => TEST_FILE.test(name) && !FUZZ_TEST_FILE.test(name))
    .sort()
    .map((name) => ({
      testFile: `${TESTS_DIR}/${name}`,
      report: `${REPORT_DIR}/${name.replace(TEST_FILE, '.test.txt')}`
    }));

/**
 * Makes the coverage runs of the test files in a contracts folder.
 *
 * @param contractsDir - The absolute path of the contracts folder.
 * @returns The runs, sorted by test file.
 */
export const repoCoverageRuns = (contractsDir: string): CoverageRun[] =>
  coverageRuns(readdirSync(join(contractsDir, TESTS_DIR)));

if (import.meta.main) {
  const contractsDir = fileURLToPath(new URL('../../../contracts', import.meta.url));
  const runs = repoCoverageRuns(contractsDir);
  // A report of an earlier run must not enter the merge.
  rmSync(join(contractsDir, REPORT_DIR), { recursive: true, force: true });
  mkdirSync(join(contractsDir, REPORT_DIR), { recursive: true });

  const failed: string[] = [];
  for (const run of runs) {
    console.log(`Coverage run: ${run.testFile}`);
    const result = Bun.spawnSync(
      ['acton', 'test', run.testFile, '--coverage', '--coverage-format', 'text', '--coverage-file', run.report],
      { cwd: contractsDir, stdout: 'inherit', stderr: 'inherit' }
    );
    if (result.exitCode !== 0) {
      failed.push(run.testFile);
    }
  }

  if (failed.length > 0) {
    console.error(`Coverage runs failed: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log(`${runs.length} coverage runs passed`);
}
