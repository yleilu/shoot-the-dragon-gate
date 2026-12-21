import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fromNano } from '@ton/core';
import type { Address } from '@ton/core';

import { oldWallet, readOldKeys, readPlan, readPlayerAddresses } from './testnet-sweep-keys';
import type { OldKey } from './testnet-sweep-keys';
import { addSentEntry, checkSentLog, readSentLog, sentLogPath } from './testnet-sweep-log';
import type { SentEntry } from './testnet-sweep-log';
import { planSweep, RESERVE } from './testnet-sweep-plan';
import type { Source, Transfer } from './testnet-sweep-plan';
import { createToncenter } from './testnet-sweep-toncenter';
import type { Clock, Toncenter } from './testnet-sweep-toncenter';
import { buildTransfer, TRANSFER_EXPIRY_S } from './testnet-sweep-transfer';

/** The time limit for the seqno of a source to increase after a send. Provisional, not measured. */
export const SEQNO_LIMIT_MS = 120_000;
/** The time between two reads of a seqno. Provisional, not measured. */
const SEQNO_POLL_MS = 3_000;
const MS_PER_SECOND = 1_000;

const USAGE = 'Usage: bun run testnet:sweep -- --env <old .env> --plan <plan.local.json> [--players <key export.json>] [--send]';

export interface SweepArgs {
  readonly env: string;
  readonly plan: string;
  readonly players?: string;
  readonly send: boolean;
}

/**
 * Reads the command line. With no `--send`, the run is a dry run.
 *
 * @param argv - The arguments after the script path.
 */
export const parseArgs = (argv: readonly string[]): SweepArgs => {
  const values = new Map<string, string>();
  let send = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = argv[index + 1];
    if (arg === '--send') {
      send = true;
    } else if ((arg === '--env' || arg === '--plan' || arg === '--players') && value !== undefined) {
      values.set(arg.slice(2), value);
      index += 1;
    } else {
      throw new Error(USAGE);
    }
  }
  const env = values.get('env');
  const plan = values.get('plan');
  const players = values.get('players');
  if (env === undefined || plan === undefined) {
    throw new Error(USAGE);
  }

  return { env, plan, ...(players === undefined ? {} : { players }), send };
};

const friendly = (address: Address): string => address.toString({ testOnly: true, bounceable: false });
const ton = (nano: bigint): string => `${fromNano(nano)} TON`;

/**
 * Reads the state of the old wallet of each key.
 *
 * @param keys - The old keys.
 * @param toncenter - The toncenter client.
 */
export const readSources = async (keys: readonly OldKey[], toncenter: Toncenter): Promise<Source[]> => {
  const sources: Source[] = [];
  for (const { name, publicKey } of keys) {
    const { address } = oldWallet(publicKey);
    sources.push({ name, address, ...(await toncenter.walletState(address)) });
  }

  return sources;
};

/**
 * The dry-run table: each source with its destinations and amounts, its fee estimate and what remains.
 * It holds addresses and amounts only.
 *
 * @param transfers - The planned transfers.
 */
export const formatPlan = (transfers: readonly Transfer[]): string => {
  const lines = transfers.flatMap(({ source, parts, fee, remains }) => [
    `${source.name} ${friendly(source.address)} (balance ${ton(source.balance)}, seqno ${source.seqno})`,
    ...parts.map(({ address, amount }) => `  -> ${friendly(address)}  ${ton(amount)}`),
    `  fee about ${ton(fee)}, remains ${ton(remains)}`,
  ]);
  const sum = (pick: (transfer: Transfer) => bigint): bigint => transfers.reduce((total, transfer) => total + pick(transfer), 0n);

  return [...lines, `${transfers.length} transfers, fees about ${ton(sum(({ fee }) => fee))}, each source keeps at least ${ton(RESERVE)}`].join('\n');
};

const waitForSeqno = async (source: Source, toncenter: Toncenter, clock: Clock): Promise<void> => {
  const start = clock.now();
  while (clock.now() - start < SEQNO_LIMIT_MS) {
    await clock.wait(SEQNO_POLL_MS);
    if ((await toncenter.walletState(source.address)).seqno > source.seqno) {
      return;
    }
  }
  throw new Error(`The seqno of ${source.name} ${friendly(source.address)} did not increase within ${SEQNO_LIMIT_MS / 1_000} s`);
};

/**
 * Sends the transfers one at a time. Before each send, it records the transfer in the sent log. After
 * each send, it waits for the seqno of the source to increase.
 *
 * @param transfers - The planned transfers.
 * @param keys - The old keys. Each source has the key of the same name.
 * @param toncenter - The toncenter client.
 * @param clock - The clock of the waits and of the expiry time.
 * @param record - Writes one entry to the sent log.
 */
export const sendTransfers = async (
  transfers: readonly Transfer[],
  keys: readonly OldKey[],
  toncenter: Toncenter,
  clock: Clock,
  record: (entry: SentEntry) => void,
): Promise<void> => {
  for (const { source, parts } of transfers) {
    const key = keys.find(({ name }) => name === source.name);
    if (key === undefined) {
      throw new Error(`No key has the name ${source.name}`);
    }
    const nowMs = clock.now();
    record({
      source: friendly(source.address),
      seqno: source.seqno,
      validUntil: Math.floor(nowMs / MS_PER_SECOND) + TRANSFER_EXPIRY_S,
      destinations: parts.map(({ address, amount }) => ({ address: friendly(address), amountTon: fromNano(amount) })),
    });
    await toncenter.sendBoc(buildTransfer({ wallet: oldWallet(key.publicKey), secretKey: key.secretKey, seqno: source.seqno, nowMs, parts }));
    console.log(`sent ${source.name} ${friendly(source.address)}, seqno ${source.seqno}`);
    await waitForSeqno(source, toncenter, clock);
  }
};

const printBalances = async (addresses: readonly Address[], toncenter: Toncenter): Promise<void> => {
  for (const address of addresses) {
    console.log(`${friendly(address)}  ${ton((await toncenter.walletState(address)).balance)}`);
  }
};

if (import.meta.main) {
  const args = parseArgs(Bun.argv.slice(2));
  const keys = readOldKeys(readFileSync(args.env, 'utf8'));
  const players = args.players === undefined ? [] : readPlayerAddresses(readFileSync(args.players, 'utf8'));
  const destinations = readPlan(readFileSync(args.plan, 'utf8'), players);
  const clock: Clock = { now: () => Date.now(), wait: (ms) => Bun.sleep(ms) };
  const apiKey = process.env.TONCENTER_API_KEY;
  const toncenter = createToncenter({ fetch, clock, ...(apiKey === undefined || apiKey === '' ? {} : { apiKey }) });
  const logPath = sentLogPath(args.plan);
  const readLog = (): string | null => (existsSync(logPath) ? readFileSync(logPath, 'utf8') : null);
  const sources = await readSources(keys, toncenter);
  const check = checkSentLog(readSentLog(readLog()), sources, destinations, clock.now());
  if (check.note !== '') {
    console.log(`Sent log ${logPath}:\n${check.note}`);
  }
  const transfers = planSweep(sources, destinations);
  console.log(formatPlan(transfers));
  if (!args.send) {
    console.log('Dry run: nothing sent. Add --send to broadcast.');
  } else if (check.blocked) {
    console.log('Refused: a send can pay a destination again. See the sent log note above.');
    process.exit(1);
  } else {
    await sendTransfers(transfers, keys, toncenter, clock, (entry) => writeFileSync(logPath, addSentEntry(readLog(), entry)));
    await printBalances([...transfers.map(({ source }) => source.address), ...destinations.map(({ address }) => address)], toncenter);
  }
}
