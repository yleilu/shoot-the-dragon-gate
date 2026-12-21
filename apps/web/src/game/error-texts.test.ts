import { describe, expect, test } from 'bun:test';
import { ERROR_TEXTS, refusedReaction } from './error-texts';

describe('refusedReaction', () => {
  test('demo#8 a refusal shows the code and name, then the why line and the fix line with the values in the slots', () => {
    const reaction = refusedReaction('1203', 'JoinBelowBlind', {
      player: 'Carol',
      balance: '0.999999999',
      blind: '1.00',
      short: '0.000000001',
    });

    expect(reaction).toEqual({
      kind: 'refused',
      head: '1203 JoinBelowBlind',
      why: 'Why: The balance of Carol is 0.999999999 DGS. A Join needs one blind: 1.00 DGS.',
      fix: 'Fix: Deposit 0.000000001 DGS or more, then press Join.',
    });
  });

  test('versioning#3 a backend of a different MAJOR.MINOR shows its own lines with the backend version', () => {
    const reaction = refusedReaction('-1', 'BackendVersionMismatch', { backendVersion: '0.2', consoleVersion: '0.1' });

    expect(reaction).toEqual({
      kind: 'refused',
      head: '-1 BackendVersionMismatch',
      why: 'Why: The backend has version 0.2. The console has version 0.1. The console sends no action of a player wallet through a backend with a different MAJOR.MINOR.',
      fix: 'Fix: Use a backend of version 0.1. Or use a console build of version 0.2.',
    });
    // Positive side: the table mismatch keeps the text of the table.
    expect(refusedReaction('-1', 'VersionMismatch', { tableVersion: '0.2', consoleVersion: '0.1' }).why).toContain('The table has version 0.2.');
  });

  test('demo#8 a code that no action of the console causes shows the fallback lines', () => {
    expect(refusedReaction('1304', 'WrongRoundId', {})).toEqual({
      kind: 'refused',
      head: '1304 WrongRoundId',
      why: 'Why: No action of the console causes this code.',
      fix: 'Fix: Report it as a defect, with the code.',
    });
  });

  test('demo#8 C6 names both causes: the chain is at another round, or a Shoot or a Pass of the shown round waits for its result', () => {
    expect(refusedReaction('C6', 'StaleScreen', { shown: '5', round: '5' })).toEqual({
      kind: 'refused',
      head: 'C6 StaleScreen',
      why: 'Why: This screen shows round 5. The chain is at round 5, or a Shoot or a Pass of round 5 waits for its result.',
      fix: 'Fix: Read the current screen, then act again.',
    });
  });

  test('demo#8 a slot with no value stays visible as its name', () => {
    expect(refusedReaction('1201', 'NotSeated', {}).why).toBe('Why: <player> has no seat at this table.');
  });

  test('demo#8 the table holds 28 codes: -1, 19 contract codes and C1 to C8', () => {
    expect(ERROR_TEXTS.map(({ code }) => code)).toEqual([
      '-1',
      '47',
      '1000',
      '1001',
      '1002',
      '1003',
      '1005',
      '1200',
      '1201',
      '1202',
      '1203',
      '1300',
      '1301',
      '1302',
      '1400',
      '1401',
      '1402',
      '1500',
      '1501',
      '1702',
      'C1',
      'C2',
      'C3',
      'C4',
      'C5',
      'C6',
      'C7',
      'C8',
    ]);
  });
});
