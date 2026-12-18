// Reads a session file of `acton test --mutate` in `contracts/build/mutation-sessions/`.
// The file is JSONL. The `session_started` line holds `contract_id`. The `session_finished` line
// holds `killed`, `survived`, `timed_out` and `compile_errors`. A mutant that does not compile is
// not a test result, so the total is the killed, survived and timed-out mutants. This is the same
// total that Acton uses for its own `mutation_score`.
import { readFileSync } from 'node:fs';

export interface MutationSession {
  readonly contract: string;
  readonly killed: number;
  readonly total: number;
  readonly share: number;
}

const MIN_KILLED_PERCENT = 90;

interface SessionLine {
  readonly event?: string;
  readonly contract_id?: string;
  readonly killed?: number;
  readonly survived?: number;
  readonly timed_out?: number;
}

/**
 * Reads the contract and the killed share from the text of a session file.
 *
 * @param jsonl - The text of the session file.
 * @returns The contract name, the killed mutants, the mutants with a test result and the share in percent.
 */
export const readMutationSession = (jsonl: string): MutationSession => {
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
  if (killed === undefined || survived === undefined || timedOut === undefined) {
    throw new Error('The session_finished line lacks a count: killed, survived and timed_out must all be present');
  }

  const total = killed + survived + timedOut;
  if (total === 0) {
    throw new Error('The session has 0 mutants, so the mutation gate proves nothing');
  }

  return {
    contract: started.contract_id,
    killed,
    total,
    share: (killed / total) * 100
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
 * @returns The line `<contract>: <share>% killed (<killed>/<total>)`.
 */
export const formatMutationReport = (session: MutationSession): string => {
  const flooredShare = session.total === 0 ? 0 : Math.floor((session.killed * 1000) / session.total) / 10;
  return `${session.contract}: ${flooredShare}% killed (${session.killed}/${session.total})`;
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  const gate = args.includes('--gate');
  const sessionPath = args.find((arg) => arg !== '--gate');
  if (sessionPath === undefined) {
    console.error('Usage: mutation-report [--gate] <session file>');
    process.exit(2);
  }

  let session: MutationSession;
  try {
    session = readMutationSession(readFileSync(sessionPath, 'utf8'));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }

  console.log(formatMutationReport(session));
  process.exit(gate && !checkMutation(session.share) ? 1 : 0);
}
