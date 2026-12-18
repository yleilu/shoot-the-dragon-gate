import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const TEST_CODE = /SetNextCards|NextCards|queuePick/;
const IMPORT_LINE = /^\s*import\s+"([^"]+)"/gm;
const ALLOWED_FOLDERS = new Set(['contracts', 'apps', 'packages', 'docs']);

// An alias import `@name/rest` maps to `<contracts folder>/name/rest.tolk`.
// An alias that has no such folder (for example `@stdlib`) gives no file and is skipped.
const resolveImport = (file: string, contractsDir: string, specifier: string): string => {
  const target = specifier.startsWith('@')
    ? join(contractsDir, specifier.slice(1))
    : join(dirname(file), specifier);
  return target.endsWith('.tolk') ? target : `${target}.tolk`;
};

/**
 * Finds the files that hold test code in a contract and in each file it imports.
 *
 * The search follows each `import` line, relative or alias. The contracts folder is the parent
 * of the folder that holds the entry file.
 *
 * @param contractFile - The entry file, for example `contracts/contracts/GameTable.tolk`.
 * @returns Each file that holds `SetNextCards`, `NextCards` or `queuePick`.
 */
export const findTestCodeInGameTable = (contractFile: string): string[] => {
  const contractsDir = dirname(dirname(resolve(contractFile)));
  const seen = new Set<string>();
  const found: string[] = [];
  const visit = (file: string): void => {
    if (seen.has(file) || !existsSync(file)) {
      return;
    }
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    if (TEST_CODE.test(text)) {
      found.push(file);
    }
    for (const match of text.matchAll(IMPORT_LINE)) {
      visit(resolveImport(file, contractsDir, match[1] ?? ''));
    }
  };
  visit(resolve(contractFile));
  return found;
};

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });

/**
 * Finds the files that deploy the test table.
 *
 * @param roots - Folders to search. A folder that does not exist is empty.
 * @returns Each file below the roots that holds `TestGameTable`.
 */
export const findTestTableDeploys = (roots: string[]): string[] =>
  roots
    .filter((root) => existsSync(root))
    .flatMap(listFiles)
    .filter((file) => readFileSync(file, 'utf8').includes('TestGameTable'));

// Exit code 0 of `git check-ignore` means the path is ignored. Any other code means it is not.
const isGitIgnored = (repoRoot: string, name: string): boolean =>
  spawnSync('git', ['-C', repoRoot, 'check-ignore', '-q', name]).status === 0;

/**
 * Finds the top-level folders that the repository does not allow.
 *
 * A folder that git ignores (for example `node_modules/`) is not a repository folder.
 * The check judges the same folders in CI and on a development machine.
 *
 * @param repoRoot - The repository root.
 * @returns Each top-level folder that is not `contracts`, `apps`, `packages`, `docs` or a dot folder.
 */
export const findBadTopLevelFolders = (repoRoot: string): string[] =>
  readdirSync(repoRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !name.startsWith('.') && !ALLOWED_FOLDERS.has(name))
    .filter((name) => !isGitIgnored(repoRoot, name))
    .sort();

if (import.meta.main) {
  const messages = [
    ...findTestCodeInGameTable('contracts/contracts/GameTable.tolk').map(
      (file) => `Test code in GameTable imports: ${file}`
    ),
    ...findTestTableDeploys(['contracts/scripts']).map((file) => `Deploy of TestGameTable: ${file}`),
    ...findBadTopLevelFolders('.').map((name) => `Top-level folder not allowed: ${name}`)
  ];
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
