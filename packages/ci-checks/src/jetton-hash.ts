import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const HASH_LINE = /^([0-9a-f]{64}) [ *](.+)$/;

const sha256 = (path: string): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  hasher.update(readFileSync(path));
  return hasher.digest('hex');
};

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });

const readHashFile = (path: string): Map<string, string> => {
  const hashes = new Map<string, string>();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    const match = HASH_LINE.exec(line);
    if (!match) {
      throw new Error(`${path}: the line is not "<sha256>  <path>": ${line}`);
    }
    hashes.set(match[2] ?? '', match[1] ?? '');
  }
  return hashes;
};

/**
 * Checks the jetton copy against its hash file.
 *
 * @param contractsDir - The folder that holds `jetton.sha256` and `jetton/`.
 * @returns One message for each changed file, each listed file that is missing and each file that the hash file does not list.
 */
export const checkJettonHashes = (contractsDir: string): string[] => {
  const listed = readHashFile(join(contractsDir, 'jetton.sha256'));
  const present = new Set(listFiles(join(contractsDir, 'jetton')).map((file) => relative(contractsDir, file)));
  const messages: string[] = [];
  for (const [path, hash] of [...listed].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!present.has(path)) {
      messages.push(`Missing file: ${path}`);
    } else if (sha256(join(contractsDir, path)) !== hash) {
      messages.push(`Changed file: ${path}`);
    }
  }
  for (const path of [...present].sort()) {
    if (!listed.has(path)) {
      messages.push(`Unlisted file: ${path}`);
    }
  }
  return messages;
};

if (import.meta.main) {
  const messages = checkJettonHashes(process.argv[2] ?? 'contracts');
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
