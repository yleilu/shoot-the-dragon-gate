import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const TOLK_NAME = /get fun `test ([^`]*)`/g;
const BUN_NAME = /(?<![\w.$])(?:test|it)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;

const TEST_FILE = /\.(test\.(tolk|tsx?)|e2e\.ts)$/;

const isSkippedDir = (parent: string, name: string): boolean =>
  name === 'node_modules' || name === 'fixtures' || (name === 'jetton' && parent.endsWith('contracts'));

const listTestFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return isSkippedDir(dir, entry.name) ? [] : listTestFiles(path);
    }
    return TEST_FILE.test(entry.name) ? [path] : [];
  });

const readNames = (path: string): string[] => {
  const text = readFileSync(path, 'utf8');
  const pattern = path.endsWith('.tolk') ? TOLK_NAME : BUN_NAME;
  return [...text.matchAll(pattern)].map((match) => match[2] ?? match[1] ?? '');
};

/**
 * Reads the test names of each test file below the roots.
 *
 * A `*.test.tolk` file gives each name in ``get fun `test <name>` `` with `test ` removed.
 * A `*.test.ts`, `*.test.tsx` or `*.e2e.ts` file gives the first string argument of `test(` and `it(`.
 * The reader skips `node_modules/`, `fixtures/` and `contracts/jetton/` folders below a root.
 *
 * @param roots - Folders to search. A folder that does not exist gives no names.
 * @returns The test names, in file order.
 */
export const readTestNames = (roots: string[]): string[] =>
  roots.filter((root) => existsSync(root)).flatMap(listTestFiles).flatMap(readNames);
