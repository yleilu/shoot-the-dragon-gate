import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const TIMEOUT_BUILD = /createCellOfTimeout|sendTimeout|Timeout\.(?:create|toCell|store)/;
// The chain libraries, and `@stdg/backend-api` of the testnet chain connection (demo.md, *Acceptance criteria*).
const CHAIN_IMPORT = /(?:\bfrom|\bimport)\s+['"](?:@ton\/sandbox|@ton\/ton|@tonconnect\/[^'"]*|@stdg\/backend-api)['"]/;
const MAINTAINER = join('src', 'chain', 'simulated', 'maintainer.ts');
const CHAIN_FOLDER = join('src', 'chain');

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });

// Lists each file below `<webRoot>/src` that passes `keep` and whose text matches `pattern`.
const search = (webRoot: string, pattern: RegExp, keep: (relativePath: string) => boolean): string[] => {
  const src = join(webRoot, 'src');
  if (!existsSync(src)) {
    return [];
  }
  return listFiles(src)
    .filter((file) => keep(relative(webRoot, file)))
    .filter((file) => pattern.test(readFileSync(file, 'utf8')))
    .sort();
};

/**
 * Finds the files that build a Timeout message outside the maintainer file.
 *
 * @param webRoot - The root of the web app. A root with no `src` folder gives no hit.
 * @returns Each file below `<webRoot>/src`, other than `src/chain/simulated/maintainer.ts`, that holds
 * `createCellOfTimeout`, `sendTimeout`, `Timeout.create`, `Timeout.toCell` or `Timeout.store`.
 */
export const findTimeoutBuilds = (webRoot: string): string[] =>
  search(webRoot, TIMEOUT_BUILD, (path) => path !== MAINTAINER);

/**
 * Finds the files that import a chain library or the backend API outside the chain folder.
 *
 * @param webRoot - The root of the web app. A root with no `src` folder gives no hit.
 * @returns Each file below `<webRoot>/src` outside `src/chain/` that imports `@ton/sandbox`,
 * `@ton/ton`, `@stdg/backend-api` or a module that starts with `@tonconnect/`.
 */
export const findChainImportsOutsideChain = (webRoot: string): string[] =>
  search(webRoot, CHAIN_IMPORT, (path) => !path.startsWith(`${CHAIN_FOLDER}/`));

if (import.meta.main) {
  const messages = [
    ...findTimeoutBuilds('apps/web').map((file) => `${file}: builds a Timeout outside the maintainer file`),
    ...findChainImportsOutsideChain('apps/web').map((file) => `${file}: imports a chain library outside src/chain`)
  ];
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
