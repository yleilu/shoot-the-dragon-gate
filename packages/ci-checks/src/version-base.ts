/**
 * Finds the base commit of the version check (`versioning.md` *CI check*).
 *
 * Reads `EVENT_NAME`, `PR_BASE` and `PUSH_BEFORE` from the environment. Writes `base=<sha>` to stdout,
 * in the format of `$GITHUB_OUTPUT`, and the base commit with the reason to stderr.
 * Exits 2 when it cannot find a base commit.
 */
const git = (...args: string[]): { readonly ok: boolean; readonly out: string } => {
  const result = Bun.spawnSync(['git', ...args], { stdout: 'pipe', stderr: 'pipe' });
  return { ok: result.exitCode === 0, out: result.stdout.toString().trim() };
};

const isCommit = (ref: string): boolean => git('cat-file', '-e', `${ref}^{commit}`).ok;

const mergeBase = (ref: string): string | null => {
  const result = git('merge-base', 'HEAD', ref);
  return result.ok && result.out !== '' ? result.out : null;
};

const ALL_ZERO = /^0+$/;

const findBase = (env: NodeJS.ProcessEnv): { readonly base: string | null; readonly reason: string } => {
  const before = env.PUSH_BEFORE ?? '';
  if (env.EVENT_NAME === 'pull_request') {
    return { base: env.PR_BASE ?? null, reason: 'the base commit of the pull request' };
  }
  if (ALL_ZERO.test(before)) {
    return isCommit('origin/dev')
      ? { base: mergeBase('origin/dev'), reason: 'a new branch: the merge base of HEAD with origin/dev' }
      : { base: mergeBase('origin/main'), reason: 'a new branch and no origin/dev: the merge base of HEAD with origin/main' };
  }
  if (!isCommit(before)) {
    return {
      base: mergeBase('origin/main'),
      reason: `the commit before the push ${before} is absent, as after a force push: the merge base of HEAD with origin/main`
    };
  }
  return { base: before, reason: 'the commit before the push' };
};

if (import.meta.main) {
  const { base, reason } = findBase(process.env);
  if (base === null || base === '') {
    console.error(`Cannot find the base commit of the version check (${reason})`);
    process.exit(2);
  }
  console.error(`Version check base commit: ${base} (${reason})`);
  console.log(`base=${base}`);
}
