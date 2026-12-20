import { intentSpecs } from './intent-specs';
import { readIntents } from './intents';
import { readTestNames } from './test-names';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Finds the intent ids that no test name holds.
 *
 * An id counts only with no letter, digit, `_` or `-` before it and no digit after it.
 *
 * @param intentIds - Ids in the form `<spec>#<n>`.
 * @param testNames - Test names.
 * @returns The ids that no name holds, in input order.
 */
export const findUncovered = (intentIds: string[], testNames: string[]): string[] =>
  intentIds.filter((id) => {
    const pattern = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(id)}(?![0-9])`);
    return !testNames.some((name) => pattern.test(name));
  });

/**
 * Checks that each intent of each spec has a test name that holds its id.
 *
 * @param specPaths - Specs to check.
 * @param roots - Folders that hold the test files.
 * @returns `ok` and one message for each fault.
 */
export const runIntentCheck = (
  specPaths: string[],
  roots: string[]
): { ok: boolean; messages: string[] } => {
  const specs = specPaths.map(readIntents);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { spec } of specs) {
    (seen.has(spec) ? duplicates : seen).add(spec);
  }

  const uncovered = findUncovered(
    specs.flatMap(({ ids }) => ids),
    readTestNames(roots)
  );
  const messages = [
    ...[...duplicates].map((spec) => `Two specs have the name: ${spec}`),
    ...uncovered.map((id) => `Uncovered intent: ${id}`)
  ];
  return { ok: messages.length === 0, messages };
};

if (import.meta.main) {
  const result = runIntentCheck(intentSpecs, ['contracts/tests', 'apps', 'packages']);
  for (const message of result.messages) {
    console.log(message);
  }
  process.exit(result.ok ? 0 : 1);
}
