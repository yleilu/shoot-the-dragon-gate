import { describe, expect, test } from 'bun:test';

import { deployCommand, versionEnv } from './contracts-deploy';

const versionFile = (version: string): string => JSON.stringify({ version, hashes: {} });
const MAINTAINER = 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

describe('contracts deploy', () => {
  test('versioning#1 versionEnv gives the three numbers of version.json, and throws on the version 0.1', () => {
    expect(versionEnv(versionFile('12.3.40'))).toEqual({
      STDG_VERSION_MAJOR: '12',
      STDG_VERSION_MINOR: '3',
      STDG_VERSION_PATCH: '40'
    });
    expect(() => versionEnv(versionFile('0.1'))).toThrow('0.1');
  });

  // Acton passes each argument after the script path to main(), so its own options go before the path.
  test('test-table#3 deployCommand puts the Acton options before the script path and the maintainer after it', () => {
    expect(deployCommand('acton', [MAINTAINER, '--net', 'testnet'])).toEqual([
      'acton',
      'script',
      '--net',
      'testnet',
      'scripts/deploy.tolk',
      MAINTAINER
    ]);
    expect(deployCommand('acton', [MAINTAINER])).toEqual(['acton', 'script', 'scripts/deploy.tolk', MAINTAINER]);
  });

  test('test-table#3 deployCommand throws with a usage text when the maintainer address is missing', () => {
    expect(() => deployCommand('acton', [])).toThrow('Usage');
  });
});
