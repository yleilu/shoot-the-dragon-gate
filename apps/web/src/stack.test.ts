import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface PackageJson {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}

const WEB_ROOT = join(import.meta.dir, '..');

const readPackage = (): PackageJson => JSON.parse(readFileSync(join(WEB_ROOT, 'package.json'), 'utf8'));

describe('the console stack', () => {
  test('demo#1 the console declares the mandated stack (MM1)', () => {
    const { dependencies = {}, devDependencies = {} } = readPackage();
    const declared = new Set([...Object.keys(dependencies), ...Object.keys(devDependencies)]);

    ['vite', 'react', 'typescript', 'tailwindcss', 'jotai'].forEach((name) => {
      expect(declared.has(name)).toBe(true);
    });
    expect(existsSync(join(WEB_ROOT, 'components.json'))).toBe(true);
  });
});
