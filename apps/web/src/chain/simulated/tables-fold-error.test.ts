import { describe, expect, test } from 'bun:test';
import type { SendMessageResult } from '@ton/sandbox';
import type { Blocks, BlockStep, Sent } from './blocks';
import { createTableRegistry } from './tables';
import type { LoggedResult, LoggedSend } from './tables';
import { startTestChain, walletOf } from './support';

const setup = async () => {
  const { world } = await startTestChain({ blockMs: 0 });
  const sents: Sent[] = [];
  // A queue of blocks that the test steers: each send never settles, and the test folds its steps.
  const blocks: Blocks = {
    enqueue: async () => {
      const sent: Sent = { settled: new Promise<SendMessageResult>(() => undefined), firstBlock: Promise.resolve(1), lastBlock: Promise.resolve(1) };
      sents.push(sent);

      return sent;
    },
    runBlock: async () => [],
    current: () => 1,
  };
  const registry = createTableRegistry(world, blocks);
  const ended: LoggedResult[] = [];
  const message: LoggedSend = {
    from: 'Bob',
    to: walletOf(world, 'Bob').address,
    op: 'Pass',
    send: async () => ({ transactions: [], events: [], externals: [] }),
    onEnded: (logged) => ended.push(logged),
  };
  await registry.enqueueLogged(message);
  const [sent] = sents;
  if (sent === undefined) {
    throw new Error('The send was not enqueued');
  }
  const stepOf = (error: boolean): BlockStep => ({ sent, transactions: [], last: true, error });

  return { registry, ended, stepOf };
};

describe('fold of the last block of a trace', () => {
  test('a trace that ends without an error runs onEnded with its result', async () => {
    const { registry, ended, stepOf } = await setup();

    registry.foldBlock([stepOf(false)]);

    expect(ended).toHaveLength(1);
  });

  test('a trace that ended with an error runs no onEnded: no false ok reaches the message', async () => {
    const { registry, ended, stepOf } = await setup();

    registry.foldBlock([stepOf(true)]);

    expect(ended).toHaveLength(0);
  });
});
