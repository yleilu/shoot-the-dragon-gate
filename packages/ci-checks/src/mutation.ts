// Reads a session file of `acton test --mutate` in `contracts/build/mutation-sessions/`.
// The file is JSONL. The `session_started` line holds `contract_id`. The `session_finished` line
// holds `killed`, `survived`, `timed_out` and `compile_errors`. A mutant that does not compile is
// not a test result, so the total is the killed, survived and timed-out mutants. This is the same
// total that Acton uses for its own `mutation_score`.
// Each `mutation_completed` line holds one record. A survivor that the exclusion rule drops counts
// neither as killed nor in the total (`docs/specs/testing.md` *Mutation testing*).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { functionSpans, reachableFunctions } from './reachability';

export interface MutationSession {
  readonly contract: string;
  readonly killed: number;
  readonly total: number;
  readonly share: number;
  readonly excluded: number;
}

/** The fields of a `mutation_completed` record that the exclusion rule reads. */
export interface MutantRecord {
  /** The mutated file, relative to the contracts folder, for example `contracts/shoe.tolk`. */
  readonly source_path: string;
  readonly line: number;
  readonly status: string;
}

const MIN_KILLED_PERCENT = 90;

interface SessionLine {
  readonly event?: string;
  readonly contract_id?: string;
  // JSON can hold null or a string here, so the reader checks the type of each count.
  readonly killed?: unknown;
  readonly survived?: unknown;
  readonly timed_out?: unknown;
  readonly record?: Partial<MutantRecord>;
}

const readRecord = (line: SessionLine): MutantRecord => {
  const record = line.record;
  if (typeof record?.source_path !== 'string' || typeof record.line !== 'number' || typeof record.status !== 'string') {
    throw new Error('A mutation_completed line lacks record.source_path, record.line or record.status');
  }
  return { source_path: record.source_path, line: record.line, status: record.status };
};

/**
 * Reads the contract and the killed share from the text of a session file.
 *
 * @param jsonl - The text of the session file.
 * @param exclude - Returns true for a survivor that does not count. With no function, each survivor counts.
 * @returns The contract name, the killed mutants, the counted mutants with a test result, the share in percent and the excluded survivors.
 */
export const readMutationSession = (
  jsonl: string,
  exclude: (record: MutantRecord) => boolean = () => false
): MutationSession => {
  const lines = jsonl
    .split('\n')
    .filter((row) => row.trim() !== '')
    .map((row) => JSON.parse(row) as SessionLine);
  const started = lines.find((line) => line.event === 'session_started');
  const finished = lines.find((line) => line.event === 'session_finished');
  if (started?.contract_id === undefined || finished === undefined) {
    throw new Error('The session file lacks a session_started line or a session_finished line');
  }

  const { killed, survived, timed_out: timedOut } = finished;
  if (typeof killed !== 'number' || typeof survived !== 'number' || typeof timedOut !== 'number') {
    throw new Error('The session_finished line lacks a count: killed, survived and timed_out must all be numbers');
  }

  const excluded = lines
    .filter((line) => line.event === 'mutation_completed')
    .map(readRecord)
    .filter((record) => record.status === 'survived' && exclude(record)).length;
  const total = killed + survived + timedOut - excluded;
  if (total === 0) {
    throw new Error('The session has 0 mutants, so the mutation gate proves nothing');
  }

  return {
    contract: started.contract_id,
    killed,
    total,
    share: (killed / total) * 100,
    excluded
  };
};

/**
 * Builds the exclusion rule of a contract. A survivor does not count when its file is in the
 * copied jetton (`docs/specs/testing.md` *Terms*: the jetton is not a game contract), or when the
 * function that holds its line is not in `reachableFunctions`. A survivor outside each function counts.
 * @throws When `reachableFunctions` throws.
 *
 * @param contractFile - The contract file, for example `contracts/contracts/GameTable.tolk`. Its
 *   parent folder is in the contracts folder, which the `source_path` of a record is relative to.
 * @returns The rule for `readMutationSession`.
 */
export const notCalledByContract = (contractFile: string): ((record: MutantRecord) => boolean) => {
  const contractsDir = dirname(dirname(resolve(contractFile)));
  const reachable = reachableFunctions(contractFile);
  return (record) => {
    if (record.source_path.startsWith('jetton/')) {
      return true;
    }
    const path = join(contractsDir, record.source_path);
    if (!existsSync(path)) {
      throw new Error(`A survivor names ${record.source_path}, which is not in ${contractsDir}`);
    }
    const span = functionSpans(readFileSync(path, 'utf8')).find(
      ({ start, end }) => start <= record.line && record.line <= end
    );
    return span !== undefined && !reachable.has(span.key);
  };
};

/**
 * Judges the killed share against testing intent 5.
 *
 * @param share - The killed share in percent.
 * @returns True when the share is 90% or more.
 */
export const checkMutation = (share: number): boolean => share >= MIN_KILLED_PERCENT;

/**
 * Formats one report line. The share is floored to one decimal, so a share below 90% never
 * prints as 90%. The floor uses the integer counts, because a float share such as 57/100 * 100
 * is 56.99999999999999.
 *
 * @param session - The result of `readMutationSession`.
 * @returns The line `<contract>: <share>% killed (<killed>/<total>), <excluded> excluded`.
 */
export const formatMutationReport = (session: MutationSession): string => {
  const flooredShare = session.total === 0 ? 0 : Math.floor((session.killed * 1000) / session.total) / 10;
  return `${session.contract}: ${flooredShare}% killed (${session.killed}/${session.total}), ${session.excluded} excluded`;
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  const gate = args.includes('--gate');
  const contractIndex = args.indexOf('--contract-file');
  const contractFile = contractIndex === -1 ? undefined : args[contractIndex + 1];
  const optionIndexes = contractIndex === -1 ? [] : [contractIndex, contractIndex + 1];
  const sessionPath = args.find((arg, index) => arg !== '--gate' && !optionIndexes.includes(index));
  if (sessionPath === undefined || (contractIndex !== -1 && contractFile === undefined)) {
    console.error('Usage: mutation-report [--gate] [--contract-file <contract file>] <session file>');
    process.exit(2);
  }

  let session: MutationSession;
  try {
    const exclude = contractFile === undefined ? undefined : notCalledByContract(contractFile);
    session = readMutationSession(readFileSync(sessionPath, 'utf8'), exclude);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }

  console.log(formatMutationReport(session));
  process.exit(gate && !checkMutation(session.share) ? 1 : 0);
}
