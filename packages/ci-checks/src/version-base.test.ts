import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, test } from 'bun:test';

import { computeHashes } from './version-check';
import type { VersionAbi } from './version-check';

const baseScript = fileURLToPath(new URL('./version-base.ts', import.meta.url));
const checkScript = fileURLToPath(new URL('./version-check.ts', import.meta.url));
const fixtures = fileURLToPath(new URL('../fixtures/version', import.meta.url));
const readAbi = (file: string): VersionAbi => JSON.parse(readFileSync(join(fixtures, file), 'utf8')) as VersionAbi;

const schemaText = readFileSync(fileURLToPath(new URL('../../backend-api/schema.json', import.meta.url)), 'utf8');
const baseHashes = computeHashes({ GameLobby: readAbi('base/GameLobby.json'), GameTable: readAbi('base/GameTable.json') }, schemaText);
const changedHashes = computeHashes(
  { GameLobby: readAbi('base/GameLobby.json'), GameTable: readAbi('GameTable-extra-getter.json') },
  schemaText
);

// A commit that no fixture repo holds, as after a force push removes the commit before the push.
const ABSENT = '0123456789abcdef0123456789abcdef01234567';
const ZERO = '0000000000000000000000000000000000000000';

// The global git config can sign commits or run hooks. The fixture repo ignores it.
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

interface Fixture {
  readonly repo: string;
  readonly abi: string;
  readonly git: (...args: string[]) => string;
  readonly commit: (files: Record<string, unknown>, message: string) => string;
}

/** A temporary git repo, and an ABI folder outside it with the changed GameTable ABI. */
const fixtureRepo = (): Fixture => {
  const folder = mkdtempSync(join(tmpdir(), 'version-base-'));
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
  const commit = (files: Record<string, unknown>, message: string): string => {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(repo, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  return { repo, abi, git, commit };
};

/**
 * A main branch at commit M, with `origin/main` at M, and a dev branch with one more commit at HEAD.
 * The ABI folder holds the changed GameTable ABI, so HEAD must store `headHashes` to pass case 1.
 */
const devAfterMain = (headHashes: Readonly<Record<string, string>>, headVersion: string): Fixture & { readonly main: string } => {
  const fixture = fixtureRepo();
  const main = fixture.commit({ 'version.json': { version: '0.1.0', hashes: baseHashes } }, 'M: main');
  // The release tag turns on case 2 and case 3 of the check (versioning.md, Before the first release).
  fixture.git('tag', 'v0.1.0', main);
  fixture.git('update-ref', 'refs/remotes/origin/main', main);
  fixture.git('checkout', '-q', '-b', 'dev');
  fixture.commit({ 'version.json': { version: headVersion, hashes: headHashes } }, 'D: dev');
  return { ...fixture, main };
};

const findBase = (repo: string, env: Record<string, string>): { readonly exitCode: number; readonly base: string; readonly out: string } => {
  const result = Bun.spawnSync(['bun', 'run', baseScript], { cwd: repo, env: { ...gitEnv, ...env } });
  const stdout = result.stdout.toString();
  const base = /^base=(.*)$/m.exec(stdout)?.[1] ?? '';
  return { exitCode: result.exitCode, base, out: stdout + result.stderr.toString() };
};

const runCheck = (repo: string, abi: string, base: string): { readonly exitCode: number; readonly out: string } => {
  const result = Bun.spawnSync(['bun', 'run', checkScript, abi, '--base', base], { cwd: repo, env: gitEnv });
  return { exitCode: result.exitCode, out: result.stdout.toString() + result.stderr.toString() };
};

describe('versioning#4 CI finds the base commit of the version check', () => {
  test('versioning#4 on a push with a readable commit before the push, the base is that commit', () => {
    const { repo, main } = devAfterMain(changedHashes, '0.2.0');
    const result = findBase(repo, { EVENT_NAME: 'push', PUSH_BEFORE: main });
    expect(result.exitCode).toBe(0);
    expect(result.base).toBe(main);
  });

  test('versioning#4 after a force push removes the commit before the push, the base is the merge base with origin/main', () => {
    const { repo, git, main } = devAfterMain(changedHashes, '0.2.0');
    // origin/dev at HEAD would give HEAD as the merge base. The force-push rule must not use it.
    git('update-ref', 'refs/remotes/origin/dev', 'HEAD');
    const result = findBase(repo, { EVENT_NAME: 'push', PUSH_BEFORE: ABSENT });
    expect(result.exitCode).toBe(0);
    expect(result.base).toBe(main);
    expect(result.out).toContain(ABSENT);
    expect(result.out).toContain('origin/main');
  });

  test('versioning#4 on a new branch the all-zero SHA gives the merge base with origin/dev', () => {
    const { repo, git, main } = devAfterMain(changedHashes, '0.2.0');
    git('checkout', '-q', '-b', 'feature');
    git('update-ref', 'refs/remotes/origin/dev', 'dev');
    const dev = git('rev-parse', 'dev');
    git('commit', '-q', '--allow-empty', '-m', 'F: feature');
    expect(findBase(repo, { EVENT_NAME: 'push', PUSH_BEFORE: ZERO }).base).toBe(dev);

    // With no origin/dev, the merge base is with origin/main.
    git('update-ref', '-d', 'refs/remotes/origin/dev');
    expect(findBase(repo, { EVENT_NAME: 'push', PUSH_BEFORE: ZERO }).base).toBe(main);
  });

  test('versioning#4 on a pull request the base is the base commit of the pull request', () => {
    const { repo, main } = devAfterMain(changedHashes, '0.2.0');
    const result = findBase(repo, { EVENT_NAME: 'pull_request', PR_BASE: main, PUSH_BEFORE: ABSENT });
    expect(result.base).toBe(main);
  });

  test('versioning#4 with the release tag v0.1.0 after a force push the check compares HEAD with the merge base, and the absent commit alone does not fail', () => {
    // HEAD raises MINOR with the new hash, so the comparison with the merge base passes.
    const { repo, abi } = devAfterMain(changedHashes, '0.2.0');
    const { base } = findBase(repo, { EVENT_NAME: 'push', PUSH_BEFORE: ABSENT });
    const result = runCheck(repo, abi, base);
    expect(result.out).not.toContain('Cannot read the base commit');
    expect(result.exitCode).toBe(0);
  });

  test('versioning#4 with the release tag v0.1.0 after a force push an interface change since the merge base with no MINOR increase fails', () => {
    const { repo, abi } = devAfterMain(changedHashes, '0.1.0');
    const { base } = findBase(repo, { EVENT_NAME: 'push', PUSH_BEFORE: ABSENT });
    const result = runCheck(repo, abi, base);
    expect(result.out).toContain('The hash GameTable changed and neither MAJOR nor MINOR increased');
    expect(result.exitCode).toBe(1);
  });
});
