import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const TEST_CODE = /SetNextCards|NextCards|queuePick/i;
const IMPORT_LINE = /^\s*import\s+"([^"]+)"/gm;
const ALLOWED_FOLDERS = new Set(['contracts', 'apps', 'packages', 'docs']);

// Library code outside the contracts of the repo. The walk does not read these imports.
// Each alias maps to the folder that Acton.toml must give it. `stdlib` is a compiler alias:
// Acton.toml must map no folder to it.
const LIBRARY_ALIASES = new Map<string, string | null>([
  ['stdlib', null],
  ['acton', '.acton']
]);

// Reads the `[import-mappings]` table of Acton.toml. A missing file gives no mappings.
const readMappings = (contractsDir: string): Map<string, string> => {
  const path = join(contractsDir, 'Acton.toml');
  const mappings = new Map<string, string>();
  if (!existsSync(path)) {
    return mappings;
  }
  const section = readFileSync(path, 'utf8').split(/^\[import-mappings\]\s*$/m)[1] ?? '';
  for (const line of section.split('\n')) {
    if (line.trimStart().startsWith('[')) {
      break;
    }
    const match = /^\s*([\w-]+)\s*=\s*"([^"]*)"/.exec(line);
    if (match) {
      mappings.set(match[1] ?? '', match[2] ?? '');
    }
  }
  return mappings;
};

// Returns the file of an import, or null for a library alias. Any other import must resolve.
const resolveImport = (
  file: string,
  contractsDir: string,
  mappings: Map<string, string>,
  specifier: string
): string | null => {
  let target: string;
  if (specifier.startsWith('@')) {
    const [alias = '', ...rest] = specifier.slice(1).split('/');
    const folder = mappings.get(alias);
    if (LIBRARY_ALIASES.has(alias)) {
      if (folder !== undefined && folder !== LIBRARY_ALIASES.get(alias)) {
        throw new Error(
          `Import "${specifier}" in ${file}: the alias @${alias} maps to ${folder}, not to the library`
        );
      }
      return null;
    }
    if (folder === undefined) {
      throw new Error(`Import "${specifier}" in ${file}: the alias @${alias} is not in Acton.toml`);
    }
    target = join(contractsDir, folder, ...rest);
  } else {
    target = join(dirname(file), specifier);
  }
  const path = target.endsWith('.tolk') ? target : `${target}.tolk`;
  if (!existsSync(path)) {
    throw new Error(`Import "${specifier}" in ${file}: the file ${path} does not exist`);
  }
  return path;
};

/**
 * Lists the files that a contract compiles: the entry file and each file it imports.
 *
 * The walk follows each `import` line, relative or alias. The contracts folder is the parent
 * of the folder that holds the entry file. It holds Acton.toml, whose `[import-mappings]` give the
 * alias folders. The aliases `@stdlib` and `@acton` are library code and the walk skips them,
 * unless Acton.toml maps `acton` to a folder other than `.acton`, or maps `stdlib` to any folder.
 * @throws When an import has an unknown alias, a library alias that maps to the wrong folder or names a file that does not exist.
 *
 * @param contractFile - The entry file, for example `contracts/contracts/GameTable.tolk`.
 * @returns The absolute path of each file, the entry file first.
 */
export const importClosure = (contractFile: string): string[] => {
  const contractsDir = dirname(dirname(resolve(contractFile)));
  const mappings = readMappings(contractsDir);
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT_LINE)) {
      const next = resolveImport(file, contractsDir, mappings, match[1] ?? '');
      if (next !== null) {
        visit(next);
      }
    }
  };
  visit(resolve(contractFile));
  return [...seen];
};

/**
 * Finds the files that hold test code in a contract and in each file it imports (`importClosure`).
 * @throws When `importClosure` throws.
 *
 * @param contractFile - The entry file, for example `contracts/contracts/GameTable.tolk`.
 * @returns Each file that holds `SetNextCards`, `NextCards` or `queuePick`.
 */
export const findTestCodeInGameTable = (contractFile: string): string[] =>
  importClosure(contractFile).filter((file) => TEST_CODE.test(readFileSync(file, 'utf8')));

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });

/** The folders that the search for a deploy of the test table reads. */
export const testTableDeployRoots = ['contracts/scripts', 'apps/web/src/chain/testnet'];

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
    ...findTestCodeInGameTable('contracts/contracts/GameLobby.tolk').map(
      (file) => `Test code in GameLobby imports: ${file}`
    ),
    ...findTestTableDeploys(testTableDeployRoots).map((file) => `Deploy of TestGameTable: ${file}`),
    ...findBadTopLevelFolders('.').map((name) => `Top-level folder not allowed: ${name}`)
  ];
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
