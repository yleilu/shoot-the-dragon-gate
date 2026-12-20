import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { readIntents } from './intents';

const fixture = fileURLToPath(new URL('../fixtures/specs/alpha.md', import.meta.url));
const noHeading = fileURLToPath(new URL('../fixtures/specs/no-intent.md', import.meta.url));
const noItem = fileURLToPath(new URL('../fixtures/specs/empty-intent.md', import.meta.url));
const spec = (name: string): string =>
  fileURLToPath(new URL(`../fixtures/specs/${name}.md`, import.meta.url));
const roundSpec = fileURLToPath(new URL('../../../docs/specs/gameplay/round.md', import.meta.url));

describe('intents', () => {
  test('testing#2 readIntents reads each numbered intent of a spec', () => {
    expect(readIntents(fixture)).toEqual({ spec: 'alpha', ids: ['alpha#1', 'alpha#2', 'alpha#3'] });
  });

  test('testing#2 readIntents reads the intents of a real spec', () => {
    expect(readIntents(roundSpec)).toEqual({
      spec: 'round',
      ids: ['round#1', 'round#2', 'round#3', 'round#4', 'round#5', 'round#6', 'round#7']
    });
  });

  test('testing#2 readIntents throws when a spec has no Intent heading', () => {
    expect(() => readIntents(noHeading)).toThrow('no `### Intent` heading');
  });

  test('testing#2 readIntents throws when the Intent block has no numbered item', () => {
    expect(() => readIntents(noItem)).toThrow('no numbered item');
  });

  test('testing#2 readIntents keeps a gap in the intent numbers', () => {
    expect(readIntents(spec('gap')).ids).toEqual(['gap#1', 'gap#2', 'gap#4']);
  });

  test('testing#2 readIntents reads a proposed intent', () => {
    expect(readIntents(spec('proposed')).ids).toEqual(['proposed#1', 'proposed#2']);
  });

  test('testing#2 readIntents stops at the next heading', () => {
    expect(readIntents(spec('heading-stop')).ids).toEqual(['heading-stop#1']);
  });

  test('testing#2 readIntents ignores a heading line inside a code fence', () => {
    expect(readIntents(spec('fence')).ids).toEqual(['fence#1', 'fence#2', 'fence#3']);
  });
});
