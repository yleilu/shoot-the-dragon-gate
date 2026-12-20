import { describe, expect, test } from 'bun:test';
import { buildHash } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import { createSerialRunner } from '../serial';
import { startSimulated } from './start';
import { START_MS, startTestChain } from './support';

const PLAYER_NAMES = ['Alice', 'Bob', 'Carol', 'Dave', 'Erin'];

describe('simulated chain start', () => {
  test('demo#5 each player wallet holds 10 TON and 200 DGS after the start', async () => {
    const { chain } = await startTestChain();

    const { players } = chain.snapshot();

    expect(players.map(({ name }) => name)).toEqual(PLAYER_NAMES);
    players.forEach(({ ton, dgs }) => {
      expect(ton).toBeGreaterThan(9_900_000_000n);
      expect(dgs).toBe(200n * UNIT);
    });
  });

  test('demo#6 the maintainer wallet holds 1 TON and the state ok after the start', async () => {
    const { chain } = await startTestChain();

    const { maintainer } = chain.snapshot();

    expect(maintainer.ton).toBe(UNIT);
    expect(maintainer.timeoutsSent).toBe(0);
    expect(maintainer.state).toBe('ok');
  });

  test('demo#6 a test sets a smaller maintainer start funding', async () => {
    const { chain } = await startTestChain({ maintainerTon: 50_000_000n });

    const { maintainer } = chain.snapshot();

    expect(maintainer.ton).toBe(50_000_000n);
    expect(maintainer.state).toBe('too low');
  });

  test('demo#2 the start deploys the lobby and one TestGameTable from the build code', async () => {
    const { chain } = await startTestChain();
    const world = await startSimulated({ nowSeconds: START_MS / 1e3 });

    const { tables } = chain.snapshot();
    const account = await world.blockchain.getContract(world.testTable.address);
    const { accountState } = account;
    const config = await world.testTable.getConfig();
    const lobbyAccount = await world.blockchain.getContract(world.lobby.address);

    expect(tables).toHaveLength(1);
    const [table] = tables;
    expect(table).toMatchObject({
      isTestTable: true,
      cardsLeft: 52,
      config: { blind: UNIT, turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 6 },
    });
    expect(accountState === undefined ? null : accountState.type).toBe('active');
    const code = accountState !== undefined && accountState.type === 'active' ? accountState.state.code : null;
    expect(code === null || code === undefined ? null : code.hash().toString('hex')).toBe(buildHash('TestGameTable'));
    expect(config === null ? null : config.maintainer.equals(world.maintainer.address)).toBe(true);
    expect(lobbyAccount.accountState === undefined ? null : lobbyAccount.accountState.type).toBe('active');
  });

  test('demo#2 the origin of the test table names the deploy wallet as its lobby', async () => {
    const world = await startSimulated({ nowSeconds: START_MS / 1e3 });

    const { lobby, tableIndex } = await world.testTable.getOrigin();
    const tableWallet = await world.testTable.getTableWallet();

    expect(lobby.equals(world.operator.address)).toBe(true);
    expect(tableIndex).toBe(2n ** 64n - 1n);
    expect(tableWallet).not.toBeNull();
  });

  test('demo#2 the serial runner runs one job at a time', async () => {
    const run = createSerialRunner();
    const record: string[] = [];
    let openGate = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });

    const first = run(async () => {
      record.push('start1');
      await gate;
      record.push('end1');
    });
    const second = run(async () => {
      record.push('start2');
      record.push('end2');
    });
    openGate();
    await Promise.all([first, second]);

    expect(record).toEqual(['start1', 'end1', 'start2', 'end2']);
  });
});
