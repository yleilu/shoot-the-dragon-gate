import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { OPEN_BOUNCE_WINDOW_S } from './open-window';

const STORAGE = join(import.meta.dir, '../../../../../contracts/contracts/lobby-storage.tolk');

describe('open bounce window', () => {
  test('demo#8 the open bounce window of the console equals OPEN_BOUNCE_WINDOW of lobby-storage.tolk', () => {
    const match = /^const OPEN_BOUNCE_WINDOW = (\d+)$/m.exec(readFileSync(STORAGE, 'utf8'));

    expect(match).not.toBeNull();
    expect(OPEN_BOUNCE_WINDOW_S).toBe(Number(match === null ? '' : match[1]));
  });
});
