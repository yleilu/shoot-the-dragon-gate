import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, test } from 'bun:test';

import { computeHashes } from './version-check';
import type { VersionAbi } from './version-check';

const script = fileURLToPath(new URL('./version-check.ts', import.meta.url));
const fixtures = fileURLToPath(new URL('../fixtures/version', import.meta.url));
const readAbi = (file: string): VersionAbi => JSON.parse(readFileSync(join(fixtures, file), 'utf8')) as VersionAbi;

const baseHashes = computeHashes({ GameLobby: readAbi('base/GameLobby.json'), GameTable: readAbi('base/GameTable.json') });
const changedHashes = computeHashes({ GameLobby: readAbi('base/GameLobby.json'), GameTable: readAbi('GameTable-extra-getter.json') });

// The global git config can sign commits or run hooks. The fixture repo ignores it.
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** A temporary git repo, and an ABI folder outside it with the changed GameTable ABI. */
const fixtureRepo = (): { readonly repo: string; readonly abi: string; readonly git: (...args: string[]) => string } => {
  const folder = mkdtempSync(join(tmpdir(), 'version-check-'));
  folders.push(folder);
  const repo = join(folder, 'repo');
  const abi = join(folder, 'abi');
  mkdirSync(repo);
  mkdirSync(abi);
  cpSync(join(fixtures, 'base/GameLobby.json'), join(abi, 'GameLobby.json'));
  cpSync(join(fixtures, 'GameTable-extra-getter.json'), join(abi, 'GameTable.json'));
  const git = (...args: string[]): string => {
    const result = Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, env: gitEnv });
    if (result.exitCode !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
    }
    return result.stdout.toString().trim();
  };
  git('init', '-q');
  return { repo, abi, git };
};

const commit = (repo: string, git: (...args: string[]) => string, files: Record<string, unknown>, message: string): string => {
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(repo, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
};

const runCheck = (repo: string, ...args: string[]): { readonly exitCode: number; readonly out: string } => {
  const result = Bun.spawnSync(['bun', 'run', script, ...args], { cwd: repo, env: gitEnv });
  return { exitCode: result.exitCode, out: result.stdout.toString() + result.stderr.toString() };
};

describe('versioning#4 the version check compares with the base commit', () => {
  // Commit A changes the ABI hash of GameTable with no MINOR increase. Commit B is a doc fix.
  const twoCommitPush = (): { readonly repo: string; readonly abi: string; readonly before: string } => {
    const { repo, abi, git } = fixtureRepo();
    const before = commit(repo, git, { 'version.json': { version: '0.1.0', hashes: baseHashes } }, 'base');
    commit(repo, git, { 'version.json': { version: '0.1.0', hashes: changedHashes } }, 'A: change the ABI');
    commit(repo, git, { 'README.md': 'doc fix\n' }, 'B: doc fix');
    return { repo, abi, before };
  };

  test('versioning#4 a push of two commits fails when the base is the commit before the push', () => {
    const { repo, abi, before } = twoCommitPush();
    const result = runCheck(repo, abi, '--base', before);
    expect(result.out).toContain('The hash GameTable changed and neither MAJOR nor MINOR increased');
    expect(result.exitCode).toBe(1);
  });

  test('versioning#4 with no base given the check compares with the parent commit of HEAD', () => {
    const { repo, abi } = twoCommitPush();
    // HEAD^ is commit A, which holds the same hashes as HEAD.
    expect(runCheck(repo, abi).exitCode).toBe(0);
  });

  test('versioning#4 a base that is not a readable commit exits 2 and never passes', () => {
    const { repo, abi } = twoCommitPush();
    const result = runCheck(repo, abi, '--base', '0123456789abcdef0123456789abcdef01234567');
    expect(result.out).toContain('Cannot read the base commit 0123456789abcdef0123456789abcdef01234567');
    expect(result.exitCode).toBe(2);
  });

  test('versioning#4 with no version.json at the base only a hash mismatch can fail', () => {
    const { repo, abi, git } = fixtureRepo();
    const before = commit(repo, git, { 'README.md': 'start\n' }, 'base with no version.json');
    commit(repo, git, { 'version.json': { version: '0.1.0', hashes: changedHashes } }, 'add version.json');
    expect(runCheck(repo, abi, '--base', before).exitCode).toBe(0);

    commit(repo, git, { 'version.json': { version: '0.1.0', hashes: baseHashes } }, 'stale hashes');
    const stale = runCheck(repo, abi, '--base', before);
    expect(stale.out).toContain('The computed hash GameTable differs from the hash in version.json');
    expect(stale.out).not.toContain('neither MAJOR nor MINOR increased');
    expect(stale.exitCode).toBe(1);
  });
});
