// The unit tests run on copies of the build output in fixtures/abi. The copies go stale when
// the contracts change. The CLI runs on the real output of `acton build` (contracts/build/abi).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface AbiType {
  readonly struct_name?: string;
}

export interface Abi {
  readonly unique_types: readonly AbiType[];
  readonly incoming_messages: readonly { readonly body_ty_idx: number }[];
  readonly get_methods: readonly { readonly name: string }[];
}

export interface AbiDiff {
  readonly extraMessages: string[];
  readonly missingMessages: string[];
  readonly getterDiff: string[];
}

const EXPECTED_EXTRA = ['SetNextCards'];

const messageNames = (abi: Abi): string[] =>
  abi.incoming_messages.map((message) => {
    const name = abi.unique_types[message.body_ty_idx]?.struct_name;
    if (name === undefined) {
      throw new Error(`Incoming message type ${message.body_ty_idx} has no struct_name`);
    }

    return name;
  });

const onlyIn = (names: readonly string[], other: readonly string[]): string[] =>
  names.filter((name) => !other.includes(name)).sort();

/**
 * Compares the ABI of GameTable with the ABI of TestGameTable.
 *
 * @param game - The ABI of GameTable.
 * @param test - The ABI of TestGameTable.
 * @returns The messages only in the test table, the messages only in the game table, and the getter differences.
 */
export const diffAbi = (game: Abi, test: Abi): AbiDiff => {
  const gameMessages = messageNames(game);
  const testMessages = messageNames(test);
  const gameGetters = game.get_methods.map((method) => method.name);
  const testGetters = test.get_methods.map((method) => method.name);

  return {
    extraMessages: onlyIn(testMessages, gameMessages),
    missingMessages: onlyIn(gameMessages, testMessages),
    getterDiff: [
      ...onlyIn(gameGetters, testGetters).map((name) => `only in GameTable: ${name}`),
      ...onlyIn(testGetters, gameGetters).map((name) => `only in TestGameTable: ${name}`)
    ]
  };
};

/**
 * Judges a diff against test-table intent 1.
 *
 * @param diff - The result of `diffAbi`.
 * @returns One message for each violation. An empty list means the check passes.
 */
export const checkAbi = (diff: AbiDiff): string[] => [
  ...(diff.extraMessages.join() === EXPECTED_EXTRA.join()
    ? []
    : [`Extra messages must be ${EXPECTED_EXTRA.join()}, found: ${diff.extraMessages.join() || 'none'}`]),
  ...diff.missingMessages.map((name) => `Missing message: ${name}`),
  ...diff.getterDiff.map((entry) => `Getter difference: ${entry}`)
];

const readAbi = (dir: string, name: string): Abi =>
  JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as Abi;

if (import.meta.main) {
  const dir = process.argv[2];
  if (dir === undefined) {
    console.error('Usage: abi-check <abi-dir>');
    process.exit(2);
  }

  const messages = checkAbi(diffAbi(readAbi(dir, 'GameTable'), readAbi(dir, 'TestGameTable')));
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
