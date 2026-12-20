import { describe, expect, test } from 'bun:test';
import { Address } from '@ton/core';
import { buildHash } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import type { TableParamsInput } from '../types';
import { openSent, startTestChain } from './support';

const createParams = (overrides: Partial<TableParamsInput> = {}): TableParamsInput => ({
  blind: UNIT,
  turnTime: 30,
  deckCount: 1,
  minPlayers: 2,
  maxSeats: 10,
  ...overrides,
});

describe('open a table through the lobby', () => {
  test('table-flow#7 the lobby refuses a table with a minimum of 1 player', async () => {
    const { chain } = await startTestChain();

    const entry = await openSent(chain, 'Carol', createParams({ minPlayers: 1 }));

    expect(entry.result).toEqual({ ok: false, exitCode: 1001, name: 'MinPlayers' });
    expect(entry).toMatchObject({ queryId: 1n, opener: 'Carol' });
    expect(chain.snapshot().tables).toHaveLength(1);
  });

  test('table-flow#7 the lobby opens a table with a minimum of 2 and a maximum of 10', async () => {
    const { chain, world } = await startTestChain();

    const entry = await openSent(chain, 'Carol', createParams());

    if (!entry.result.ok) {
      throw new Error(`The open failed with ${entry.result.exitCode} ${entry.result.name}`);
    }
    const { table } = entry.result;
    const { tables } = chain.snapshot();
    expect(tables.map(({ label, isTestTable }) => ({ label, isTestTable }))).toEqual([
      { label: 'Test table', isTestTable: true },
      { label: 'Table #0', isTestTable: false },
    ]);
    expect(tables[1]).toMatchObject({
      address: table,
      config: { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 10 },
    });
    const { accountState } = await world.blockchain.getContract(Address.parseRaw(table));
    const code = accountState !== undefined && accountState.type === 'active' ? accountState.state.code : null;
    expect(code === null || code === undefined ? null : code.hash().toString('hex')).toBe(buildHash('GameTable'));
  });

  test('demo#1 the open log holds each open, newest first', async () => {
    const { chain } = await startTestChain();

    const refused = await openSent(chain, 'Carol', createParams({ minPlayers: 1 }));
    const opened = await openSent(chain, 'Dave', createParams());

    const { openLog } = chain.snapshot();
    expect(openLog.map(({ queryId }) => queryId)).toEqual([2n, 1n]);
    expect(openLog).toEqual([opened, refused]);
    expect(chain.messageLog().slice(-2)).toEqual([
      expect.objectContaining({ from: 'Carol', op: 'OpenTable' }),
      expect.objectContaining({ from: 'Dave', op: 'OpenTable' }),
    ]);
  });
});
