import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface VersionEnv {
  readonly STDG_VERSION_MAJOR: string;
  readonly STDG_VERSION_MINOR: string;
  readonly STDG_VERSION_PATCH: string;
}

const VERSION = /^([0-9]+)\.([0-9]+)\.([0-9]+)$/;
const DEPLOY_SCRIPT = 'scripts/deploy.tolk';
const USAGE = 'Usage: bun run contracts:deploy -- <maintainer address> [Acton options, for example --net testnet]';

/**
 * Gives the version of `version.json` as the environment of the deploy script.
 *
 * @param versionJsonText - The text of `version.json`.
 * @returns The three numbers of the version, as the variables that `scripts/deploy.tolk` reads.
 */
export const versionEnv = (versionJsonText: string): VersionEnv => {
  const { version } = JSON.parse(versionJsonText);
  const match = typeof version === 'string' ? VERSION.exec(version) : null;
  if (match === null) {
    throw new Error(`version.json has the version ${String(version)}, not MAJOR.MINOR.PATCH`);
  }
  const [, major, minor, patch] = match;

  return { STDG_VERSION_MAJOR: major, STDG_VERSION_MINOR: minor, STDG_VERSION_PATCH: patch };
};

/**
 * Gives the command that runs the deploy script. Acton passes each argument after the script path to
 * main(), also an Acton option. So the Acton options go before the path.
 *
 * @param acton - The path of the Acton binary.
 * @param args - The maintainer address, then the Acton options, each unchanged.
 * @returns The command and its arguments, to run in `contracts/`.
 */
export const deployCommand = (acton: string, args: readonly string[]): string[] => {
  const [maintainer, ...options] = args;
  if (maintainer === undefined || maintainer.startsWith('-')) {
    throw new Error(USAGE);
  }

  return [acton, 'script', ...options, DEPLOY_SCRIPT, maintainer];
};

if (import.meta.main) {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const env = versionEnv(readFileSync(join(root, 'version.json'), 'utf8'));
  const command = deployCommand(join(homedir(), '.acton', 'bin', 'acton'), Bun.argv.slice(2));
  const deploy = Bun.spawn(command, {
    cwd: join(root, 'contracts'),
    env: { ...process.env, ...env },
    stdio: ['inherit', 'inherit', 'inherit']
  });
  process.exit(await deploy.exited);
}
