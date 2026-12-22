import { describe, expect, test } from 'bun:test';
import { ERROR_TEXTS, TESTNET_ERROR_TEXTS, refusedReaction } from './error-texts';

describe('refusedReaction', () => {
  test('demo#8 a refusal shows the code and name, then the why line and the fix line with the values in the slots', () => {
    const reaction = refusedReaction('1203', 'JoinBelowBlind', {
      player: 'Carol',
      balance: '0.999999999',
      blind: '1.00',
      short: '0.000000001',
    }, 'simulated');

    expect(reaction).toEqual({
      kind: 'refused',
      head: '1203 JoinBelowBlind',
      why: 'Why: The table balance of Carol is 0.999999999 DGS. A Join needs one blind: 1.00 DGS.',
      fix: 'Fix: Deposit 0.000000001 DGS or more, then press Join.',
    });
  });

  test('versioning#3 a backend of a different MAJOR.MINOR shows its own lines with the backend version', () => {
    const reaction = refusedReaction('-1', 'BackendVersionMismatch', { backendVersion: '0.2', consoleVersion: '0.1' }, 'simulated');

    expect(reaction).toEqual({
      kind: 'refused',
      head: '-1 BackendVersionMismatch',
      why: 'Why: The backend has version 0.2. The console has version 0.1. The console sends no action of a player wallet through a backend with a different MAJOR.MINOR.',
      fix: 'Fix: Use a backend of version 0.1. Or use a console build of version 0.2.',
    });
    // Positive side: the table mismatch keeps the text of the table.
    expect(refusedReaction('-1', 'VersionMismatch', { tableVersion: '0.2', consoleVersion: '0.1' }, 'simulated').why).toContain('The table has version 0.2.');
  });

  test('demo#8 a code that no action of the console causes shows the fallback lines', () => {
    expect(refusedReaction('1304', 'WrongRoundId', {}, 'simulated')).toEqual({
      kind: 'refused',
      head: '1304 WrongRoundId',
      why: 'Why: No action of the console causes this code.',
      fix: 'Fix: Report it as a defect, with the code.',
    });
  });

  test('demo#8 C6 names both causes: the chain is at another round, or a Shoot or a Pass of the shown round waits for its result', () => {
    expect(refusedReaction('C6', 'StaleScreen', { shown: '5', round: '5' }, 'simulated')).toEqual({
      kind: 'refused',
      head: 'C6 StaleScreen',
      why: 'Why: This screen shows round 5. The chain is at round 5, or a Shoot or a Pass of round 5 waits for its result.',
      fix: 'Fix: Read the current screen, then act again.',
    });
  });

  test('demo#8 a slot with no value stays visible as its name', () => {
    expect(refusedReaction('1201', 'NotSeated', {}, 'simulated').why).toBe('Why: <player> has no seat at this table.');
  });

  test('demo#8 1200 has no row: its reaction shows the fallback why line', () => {
    expect(ERROR_TEXTS.some(({ code }) => code === '1200')).toBe(false);
    expect(refusedReaction('1200', 'AlreadySeated', {}, 'simulated').why).toBe('Why: No action of the console causes this code.');
  });

  test('demo#8 the table holds 27 codes: -1, 18 contract codes and C1 to C8', () => {
    expect(ERROR_TEXTS.map(({ code }) => code)).toEqual([
      '-1',
      '47',
      '1000',
      '1001',
      '1002',
      '1003',
      '1005',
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

  test('testnet fix texts name no faucet', () => {
    const codes = [...ERROR_TEXTS, ...TESTNET_ERROR_TEXTS].map(({ code, name }) => ({ code, name }));
    const fixes = codes.map(({ code, name }) => refusedReaction(code, name, { player: 'Carol', address: '0QAAddress' }, 'testnet').fix);

    expect(fixes.filter((fix) => /faucet|\+10 TON|\+100 DGS/.test(fix))).toEqual([]);
    // Positive side: the simulated mode keeps the faucet step.
    expect(refusedReaction('C5', 'WalletTonLow', { player: 'Carol' }, 'simulated').fix).toBe('Fix: Press "+10 TON" for Carol on the lobby page.');
  });

  test('testnet fix of 47 is Deposit <wallet> DGS or less.', () => {
    const values = { player: 'Carol', wallet: '3.00', amount: '5.00' };

    expect(refusedReaction('47', 'BalanceError', values, 'testnet').fix).toBe('Fix: Deposit 3.00 DGS or less.');
    expect(refusedReaction('47', 'BalanceError', values, 'simulated').fix).toBe(
      'Fix: Deposit 3.00 DGS or less. Or press "+100 DGS" for Carol on the lobby page.',
    );
  });

  test('testnet C5 names the address because of the mode, not because of a slot', () => {
    expect(refusedReaction('C5', 'WalletTonLow', { address: '0QAAddress' }, 'testnet').fix).toBe('Fix: Send TON to 0QAAddress');
  });
});
