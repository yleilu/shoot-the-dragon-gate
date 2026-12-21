import { Cell, loadMessage } from '@ton/core';
import type { Message } from '@ton/core';
import type { Blockchain, BlockchainTransaction, SendMessageResult } from '@ton/sandbox';

/** One send of the simulated chain, with the result of its trace and the blocks of its first and last transaction. */
export interface Sent {
  readonly settled: Promise<SendMessageResult>;
  readonly firstBlock: Promise<number>;
  readonly lastBlock: Promise<number>;
}

/** The transactions that one send ran in one block, in the order in which they ran. */
export interface BlockStep {
  readonly sent: Sent;
  readonly transactions: readonly BlockchainTransaction[];
  /** True when the trace of the send ends in this block. Its finality block is the next block. */
  readonly last: boolean;
  /** True when the trace threw in this block. It has no result, so it gets no `onEnded`. */
  readonly error: boolean;
}

/** True for the last transaction that a trace runs. Each later message of the trace drops (misuse case 42). */
export type StopAfter = (transaction: BlockchainTransaction) => boolean;

/** The blocks of the simulated chain (`demo.md` *Blocks*). */
export interface Blocks {
  /**
   * Puts the external message of `send` on the list of the next block. With a block interval of 0,
   * runs it at once. With `stopAfter`, the trace ends after the first transaction that it accepts.
   */
  readonly enqueue: (send: () => Promise<SendMessageResult>, stopAfter?: StopAfter) => Promise<Sent>;
  /**
   * Runs one block: the finality of each trace that ended in the previous block, then each message
   * of the list. Gives the transactions of the block for each send, in the order in which they ran.
   */
  readonly runBlock: () => Promise<readonly BlockStep[]>;
  /** The number of the current block. It starts at 0. */
  readonly current: () => number;
}

interface Settle<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
}

const settleLater = <T>(): Settle<T> => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

interface Trace {
  readonly message: Message;
  readonly sent: Sent;
  readonly settled: Settle<SendMessageResult>;
  readonly firstBlock: Settle<number>;
  readonly lastBlock: Settle<number>;
  readonly transactions: BlockchainTransaction[];
  steps: AsyncIterator<BlockchainTransaction> | null;
  readonly stopAfter: StopAfter;
  /** The number of the messages of this trace on the list of the next block. */
  due: number;
  error: { readonly cause: unknown } | null;
}

/** The queue of the sandbox chain whose `pushMessage` each sandbox wrapper calls. */
interface PushTarget {
  pushMessage: (message: Message | Cell) => Promise<void>;
}

/** The messages that a transaction puts on the list of the next block: each internal message and each bounce. */
const nextMessagesOf = (transaction: BlockchainTransaction): number =>
  [...transaction.outMessages.values()].filter(({ info }) => info.type !== 'external-out').length;

/**
 * Captures the one external message of `send`: the queue of the chain keeps no message during that
 * call, so the sandbox wrapper runs an empty queue.
 */
const captureExternal = async (blockchain: Blockchain, send: () => Promise<SendMessageResult>): Promise<Message> => {
  // @ton/sandbox 0.45.0 has no public `pushMessage`: each wrapper (`Blockchain.provider`,
  // `Blockchain.sender`) pushes through the protected `defaultQueueManager`, so the capture replaces its method.
  const queue = (blockchain as unknown as { readonly defaultQueueManager: PushTarget }).defaultQueueManager;
  const captured: Message[] = [];
  const push = queue.pushMessage;
  queue.pushMessage = async (message) => {
    captured.push(message instanceof Cell ? loadMessage(message.beginParse()) : message);
  };
  try {
    await send();
  } finally {
    queue.pushMessage = push;
  }
  const [message] = captured;
  if (message === undefined || captured.length > 1) {
    throw new Error(`A send must push one external message. It pushed ${captured.length}.`);
  }

  return message;
};

/** The result of a send from the transactions of its trace. */
export const resultOf = (transactions: readonly BlockchainTransaction[]): SendMessageResult => ({
  transactions: [...transactions],
  events: transactions.flatMap(({ events }) => events),
  externals: transactions.flatMap(({ externals }) => externals),
});

/**
 * Creates the blocks of a simulated chain. With `blockMs` above 0, each send waits for the next
 * block, and each message hop of its trace takes one block. Its result comes at the finality block,
 * the block after the block of its last transaction (`demo.md` *Blocks*).
 *
 * @param blockchain - The sandbox chain.
 * @param blockMs - The block interval in milliseconds. 0 runs each send at once.
 */
export const createBlocks = (blockchain: Blockchain, blockMs: number): Blocks => {
  let block = 0;
  // The traces in the order of their messages on the list of the next block.
  let traces: Trace[] = [];
  // The traces whose last transaction ran in the previous block.
  let ended: Trace[] = [];

  const end = (trace: Trace): void => {
    trace.firstBlock.resolve(block);
    trace.lastBlock.resolve(block);
    ended.push(trace);
  };

  const step = async (trace: Trace): Promise<BlockStep> => {
    const before = trace.transactions.length;
    try {
      if (trace.steps === null) {
        trace.steps = await blockchain.sendMessageIter(trace.message, { allowParallel: true });
        trace.firstBlock.resolve(block);
      }
      let next = 0;
      for (let hop = 0; hop < trace.due; hop += 1) {
        const { done, value } = await trace.steps.next();
        if (done === true) {
          break;
        }
        trace.transactions.push(value);
        if (trace.stopAfter(value)) {
          next = 0;
          break;
        }
        next += nextMessagesOf(value);
      }
      trace.due = next;
    } catch (cause) {
      trace.error = { cause };
      trace.due = 0;
    }
    if (trace.due === 0) {
      end(trace);
    }

    return { sent: trace.sent, transactions: trace.transactions.slice(before), last: trace.due === 0, error: trace.error !== null };
  };

  const runBlock = async (): Promise<readonly BlockStep[]> => {
    block += 1;
    ended.forEach(({ settled, transactions, error }) => {
      if (error === null) {
        settled.resolve(resultOf(transactions));
      } else {
        settled.reject(error.cause);
      }
    });
    ended = [];
    const steps: BlockStep[] = [];
    for (const trace of traces) {
      steps.push(await step(trace));
    }
    traces = traces.filter(({ due }) => due > 0);

    return steps;
  };

  // With a block interval of 0: each transaction of the trace runs at once, up to the stop.
  const runAtOnce = async (send: () => Promise<SendMessageResult>, stopAfter: StopAfter | undefined): Promise<SendMessageResult> => {
    if (stopAfter === undefined) {
      return send();
    }
    const steps = await blockchain.sendMessageIter(await captureExternal(blockchain, send), { allowParallel: true });
    const transactions: BlockchainTransaction[] = [];
    for await (const transaction of steps) {
      transactions.push(transaction);
      if (stopAfter(transaction)) {
        break;
      }
    }

    return resultOf(transactions);
  };

  const enqueue = async (send: () => Promise<SendMessageResult>, stopAfter?: StopAfter): Promise<Sent> => {
    if (blockMs === 0) {
      const result = await runAtOnce(send, stopAfter);

      return { settled: Promise.resolve(result), firstBlock: Promise.resolve(block), lastBlock: Promise.resolve(block) };
    }
    const message = await captureExternal(blockchain, send);
    const settled = settleLater<SendMessageResult>();
    const firstBlock = settleLater<number>();
    const lastBlock = settleLater<number>();
    const trace: Trace = {
      message,
      sent: { settled: settled.promise, firstBlock: firstBlock.promise, lastBlock: lastBlock.promise },
      settled,
      firstBlock,
      lastBlock,
      transactions: [],
      steps: null,
      stopAfter: stopAfter ?? (() => false),
      due: 1,
      error: null,
    };
    traces.push(trace);

    return trace.sent;
  };

  return { enqueue, runBlock, current: () => block };
};
