import { describe, expect, test } from 'bun:test';
import { Address } from '@ton/core';
import { internal } from '@ton/sandbox';
import type { BlockchainTransaction } from '@ton/sandbox';
import { buildHash, errorName, GameLobby, gameLobby, minTon } from '@stdg/contracts-ts';
import { UNIT } from '../../game/format';
import type { ActionResult, ChainSnapshot, TableParamsInput } from '../types';
import type { SimulatedChain } from './chain';
import { openResultOf } from './lobby';
import { OPEN_BOUNCE_WINDOW_S } from './open-window';
import { firstFailedTransaction, isTo } from './start';
import { doublePrices, jobsDone, nextBlock, openSent, recordHops, startTestChain, walletOf, watch } from './support';

/** Waits for the next snapshot that the chain publishes. */
const nextSnapshot = (chain: SimulatedChain): Promise<ChainSnapshot> =>
  new Promise((resolve) => {
    const stop = chain.subscribe((snapshot) => {
      stop();
      resolve(snapshot);
    });
  });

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
      throw new Error(`The open failed with ${entry.result.name}`);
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

  test('demo#2 a bounced deploy gives the open result of TableDeployBounced, with the exit code of the table', async () => {
    const { world } = await startTestChain();
    const carol = walletOf(world, 'Carol');
    const body = GameLobby.createCellOfOpenTable({
      queryId: 5n,
      params: gameLobby.TableParams.create({ blind: UNIT, turnTime: 30n, deckCount: 1n, minPlayers: 2n, maxSeats: 6n }),
    });
    const value = minTon('OpenTable', world.feePrices());
    const steps = await world.blockchain.sendMessageIter(
      internal({ from: carol.address, to: world.lobby.address, value, body }),
    );
    const transactions: BlockchainTransaction[] = [];

    // The lobby step runs at the start prices. Then the prices double two times, so the InitTable of the
    // deploy has too little TON. One doubling leaves enough TON for the InitTable.
    const collect = async (): Promise<void> => {
      const step = await steps.next();
      if (step.done === true) {
        return;
      }
      transactions.push(step.value);
      const { inMessage } = step.value;
      if (transactions.length === 1 && inMessage !== undefined && inMessage !== null && isTo(inMessage, world.lobby.address)) {
        doublePrices(world.blockchain);
        doublePrices(world.blockchain);
      }
      await collect();
    };
    await collect();
    const failure = firstFailedTransaction({ transactions, events: [], externals: [] });
    const outcome: ActionResult =
      failure === null ? { ok: true } : { ok: false, exitCode: failure.exitCode, name: errorName(failure.exitCode) };

    const result = openResultOf(transactions, outcome, { lobby: world.lobby.address, opener: carol.address, queryId: 5n });
    const other = openResultOf(transactions, outcome, { lobby: world.lobby.address, opener: carol.address, queryId: 6n });

    expect(failure).toEqual({ exitCode: 1100 });
    expect(result).toEqual({ ok: false, exitCode: 1100, name: 'NotEnoughTon' });
    expect(other).toBeNull();
  });

  test('demo#8 an open whose replies stop gets C8 OpenNoReply after its expiry time and enables the next open', async () => {
    const { chain } = await startTestChain();
    chain.stopOpenReplies();
    const published = nextSnapshot(chain);
    const sent = chain.openTable('Carol', createParams());
    const { pendingOpen, chainTime } = await published;
    if (pendingOpen === null) {
      throw new Error('The open with no reply has no pending open');
    }
    const { expiresAt } = pendingOpen;

    await chain.testControls.moveChainTime(expiresAt - chainTime);
    const atExpiry = chain.snapshot();
    await chain.testControls.moveChainTime(1);
    const entry = await sent;
    const next = await openSent(chain, 'Dave', createParams());

    expect(pendingOpen).toEqual({ queryId: 1n, openedAt: chainTime, expiresAt: chainTime + OPEN_BOUNCE_WINDOW_S });
    expect(atExpiry).toMatchObject({ chainTime: expiresAt, pendingOpen, openLog: [] });
    expect(entry).toEqual({
      queryId: 1n,
      opener: 'Carol',
      params: createParams(),
      result: { ok: false, code: 'C8', name: 'OpenNoReply', expiry: expiresAt },
    });
    expect(next.result.ok).toBe(true);
    expect(chain.snapshot()).toMatchObject({ pendingOpen: null, openLog: [next, entry] });
  });

  test('demo#2 demo#8 an open with blocks', async () => {
    const blockMs = 400;
    const test = await startTestChain({ blockMs });
    const { chain, world } = test;
    const hops = recordHops(test);
    const opens = () => chain.messageLog().filter(({ op }) => op === 'OpenTable');
    let published: ChainSnapshot | null = null;
    chain.subscribe((snapshot) => {
      published = snapshot;
    });

    const seen = watch(chain.openTable('Carol', createParams()));
    await jobsDone(test.run);
    let resultBlock = -1;
    let shownLog: ChainSnapshot['openLog'] = [];
    for (let blocks = 0; seen.result === null && blocks < 30; blocks += 1) {
      await nextBlock(test, blockMs);
      resultBlock = chain.blockNumber();
      shownLog = (published as ChainSnapshot | null)?.openLog ?? [];
    }

    const [opened] = opens();
    expect(seen.result).toMatchObject({ queryId: 1n, result: { ok: true } });
    expect(opened?.lastBlock).toBeGreaterThan(opened?.block ?? 0);
    expect(resultBlock).toBe((opened?.lastBlock ?? 0) + 1);
    // The snapshot that the page gets at the finality block holds the open log entry.
    expect(shownLog).toEqual([expect.objectContaining({ queryId: 1n, result: expect.objectContaining({ ok: true }) })]);

    chain.stopOpenReplies();
    void chain.openTable('Dave', createParams());
    await jobsDone(test.run);
    const first = hops.length;
    for (let blocks = 0; opens().length < 2 && blocks < 30; blocks += 1) {
      await nextBlock(test, blockMs);
    }
    await nextBlock(test, blockMs);
    await nextBlock(test, blockMs);

    const stopped = hops.slice(first);
    const deploy = stopped.at(-1)?.transaction.inMessage;
    expect(deploy?.info.type === 'internal' && deploy.info.src.equals(world.lobby.address)).toBe(true);
    expect(deploy?.init ?? null).not.toBeNull();
    expect(stopped.at(-1)?.block).toBe(opens()[1]?.lastBlock ?? -1);
  });
});
