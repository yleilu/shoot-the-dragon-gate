import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { knownRisksText } from './known-risks';

const readme = readFileSync(fileURLToPath(new URL('../../../README.md', import.meta.url)), 'utf8');
const risks = knownRisksText(readme);

describe('README Known risks', () => {
  test('architecture#3 the Known risks text holds maintainer and production', () => {
    expect(risks).toContain('maintainer');
    expect(risks).toContain('production');
  });

  test('table#3 the Known risks text holds storage fee and production', () => {
    expect(risks).toContain('storage fee');
    expect(risks).toContain('production');
  });

  test('jetton#1 the Known risks text holds wallet discovery and production', () => {
    expect(risks).toContain('wallet discovery');
    expect(risks).toContain('production');
  });

  test('demo#1 the Known risks text holds localStorage and TON Connect', () => {
    expect(risks).toContain('localStorage');
    expect(risks).toContain('TON Connect');
  });

  test('testing#2 knownRisksText throws when the README has no Known risks heading', () => {
    expect(() => knownRisksText('# Title\n\n## Other\n\ntext\n')).toThrow('Known risks');
  });

  test('testing#2 knownRisksText stops at the next heading of level 2', () => {
    const text = knownRisksText('## Known risks\n\nrisk a\n\n### Sub\n\nrisk b\n\n## Next\n\nother\n');

    expect(text).toContain('risk b');
    expect(text).not.toContain('other');
  });
});
