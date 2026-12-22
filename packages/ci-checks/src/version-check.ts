import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// The key `ty_idx`, and each key that ends in `_ty_idx`, holds a type index, or a list of them.
interface AbiType {
  readonly kind: string;
  readonly struct_name?: string;
  readonly enum_name?: string;
  readonly alias_name?: string;
  readonly [key: string]: unknown;
}

interface AbiField {
  readonly name: string;
  readonly ty_idx: number;
}

interface AbiDeclaration {
  readonly kind: string;
  readonly name: string;
  readonly [key: string]: unknown;
}

export interface VersionAbi {
  readonly unique_types: readonly AbiType[];
  readonly declarations: readonly AbiDeclaration[];
  readonly emitted_events: readonly { readonly body_ty_idx: number }[];
  readonly get_methods: readonly {
    readonly name: string;
    readonly parameters: readonly AbiField[];
    readonly return_ty_idx: number;
  }[];
}

export interface VersionFile {
  readonly version: string;
  readonly hashes: Readonly<Record<string, string>>;
}

const VERSION = /^([0-9]+)\.([0-9]+)\.([0-9]+)$/;
const UPKEEP_KEY = 'upkeep';
const SCHEMA_PATH = fileURLToPath(new URL('../../backend-api/schema.json', import.meta.url));

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sortKeys(item)])
    );
  }
  return value;
};

/**
 * Hashes a JSON value so that the order of the keys does not matter.
 *
 * @param abi - The ABI, or any JSON value.
 * @returns The SHA-256 of the JSON text with sorted keys, in lower-case hex.
 */
export const abiHash = (abi: unknown): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  hasher.update(JSON.stringify(sortKeys(abi)));
  return hasher.digest('hex');
};

const INDEX_KEY = 'ty_idx';
const INDEX_SUFFIX = `_${INDEX_KEY}`;
const isIndexKey = (key: string): boolean => key === INDEX_KEY || key.endsWith(INDEX_SUFFIX);
const DECLARATION_KIND: Readonly<Record<string, string>> = { StructRef: 'struct', EnumRef: 'enum', AliasRef: 'alias' };

// A type index changes when an unrelated type enters the ABI. So the layout writes each type in full:
// each `<name>_ty_idx` key becomes `<name>`, and `ty_idx` becomes `type`, with the type that the index names.
const expandIndexes = (abi: VersionAbi, value: unknown, path: readonly number[]): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => expandIndexes(abi, item, path));
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (!isIndexKey(key)) {
        return [key, expandIndexes(abi, item, path)];
      }
      const name = key === INDEX_KEY ? 'type' : key.slice(0, -INDEX_SUFFIX.length);
      const indexes = Array.isArray(item) ? (item as number[]) : null;
      return [name, indexes === null ? describeType(abi, item as number, path) : indexes.map((index) => describeType(abi, index, path))];
    })
  );
};

// A struct, an enum or an alias refers to its declaration by name. The layout writes the declaration in full.
const describeType = (abi: VersionAbi, index: number, seen: readonly number[] = []): unknown => {
  const type = abi.unique_types[index];
  if (type === undefined) {
    throw new Error(`The ABI has no type ${index}`);
  }
  const name = type.struct_name ?? type.enum_name ?? type.alias_name;
  if (seen.includes(index)) {
    return { recursive: name };
  }
  const path = [...seen, index];
  const described = expandIndexes(abi, type, path) as Record<string, unknown>;
  const kind = DECLARATION_KIND[type.kind];
  if (kind === undefined) {
    return described;
  }
  const declaration = abi.declarations.find((entry) => entry.kind === kind && entry.name === name);
  if (declaration === undefined) {
    throw new Error(`The ABI has no ${kind} declaration ${name}`);
  }
  // The `ty_idx` of a declaration is the index of the type itself.
  const { [INDEX_KEY]: _self, ...body } = declaration;
  return { ...described, declaration: expandIndexes(abi, body, path) };
};

const structIndex = (abi: VersionAbi, name: string): number => {
  const index = abi.unique_types.findIndex((type) => type.kind === 'StructRef' && type.struct_name === name);
  if (index < 0) {
    throw new Error(`The ABI of GameTable has no struct ${name}`);
  }
  return index;
};

const describeGetter = (abi: VersionAbi, name: string): unknown => {
  const getter = abi.get_methods.find((method) => method.name === name);
  return getter === undefined
    ? null
    : {
        name,
        parameters: getter.parameters.map((parameter) => ({ name: parameter.name, type: describeType(abi, parameter.ty_idx) })),
        returns: describeType(abi, getter.return_ty_idx)
      };
};

/**
 * Reads the upkeep interface from the ABI of GameTable (`versioning.md` *Terms*).
 *
 * @param abi - The ABI of GameTable.
 * @returns The opcode and the fields of `Timeout`, the fields of `UpkeepState`, the event entry of `UpkeepState`,
 * and the name, the parameters and the return type of `get_upkeep_state` and `get_version`.
 */
export const upkeepLayout = (abi: VersionAbi): unknown => {
  const upkeepIndex = structIndex(abi, 'UpkeepState');
  return {
    timeout: describeType(abi, structIndex(abi, 'Timeout')),
    upkeepState: describeType(abi, upkeepIndex),
    upkeepEvent: abi.emitted_events.some((event) => event.body_ty_idx === upkeepIndex),
    getUpkeepState: describeGetter(abi, 'get_upkeep_state'),
    getVersion: describeGetter(abi, 'get_version')
  };
};

/**
 * Hashes the backend API schema (`versioning.md` *Backend API schema*).
 *
 * @param schemaText - The text of `packages/backend-api/schema.json`.
 * @returns The SHA-256 of the canonical JSON of the schema: sorted keys, no white space.
 */
export const backendApiHash = (schemaText: string): string => abiHash(JSON.parse(schemaText));

/**
 * Computes each hash that `version.json` stores.
 *
 * @param abis - The ABI of each production contract.
 * @param schemaText - The text of the backend API schema.
 * @returns The hash of each ABI, the hash of the upkeep layout and the hash of the backend API schema.
 */
export const computeHashes = (
  abis: { readonly GameLobby: VersionAbi; readonly GameTable: VersionAbi },
  schemaText: string
): Record<string, string> => ({
  GameLobby: abiHash(abis.GameLobby),
  GameTable: abiHash(abis.GameTable),
  [UPKEEP_KEY]: abiHash(upkeepLayout(abis.GameTable)),
  backend: backendApiHash(schemaText)
});

const parse = (version: string): readonly [number, number] | null => {
  const match = VERSION.exec(version);
  return match === null ? null : [Number(match[1]), Number(match[2])];
};

/**
 * Applies the CI check of `versioning.md` to a version file.
 *
 * @param current - The `version.json` of this commit.
 * @param computed - The hashes that CI computed from the build.
 * @param previous - The `version.json` of the base commit, or null when the base commit has none.
 * @param released - True when the repo has a release tag. With no release tag, the check runs only the form check
 * and case 1 (`versioning.md` *Before the first release*).
 * @returns One message for each failure. An empty list means the check passes.
 */
export const checkVersion = (
  current: VersionFile,
  computed: Readonly<Record<string, string>>,
  previous: VersionFile | null,
  released: boolean
): string[] => {
  const keys = (...maps: readonly Readonly<Record<string, string>>[]): string[] => [...new Set(maps.flatMap((map) => Object.keys(map)))].sort();
  const messages: string[] = [];

  const now = parse(current.version);
  if (now === null) {
    return [`Version ${current.version} does not match MAJOR.MINOR.PATCH`];
  }

  for (const key of keys(computed, current.hashes)) {
    if (computed[key] !== current.hashes[key]) {
      messages.push(`The computed hash ${key} differs from the hash in version.json`);
    }
  }

  const before = previous === null ? null : parse(previous.version);
  if (!released || previous === null || before === null) {
    return messages;
  }

  const raised = now[0] > before[0] || now[1] > before[1];
  for (const key of keys(current.hashes, previous.hashes)) {
    if (current.hashes[key] === previous.hashes[key]) {
      continue;
    }
    if (key === UPKEEP_KEY) {
      messages.push(`The hash ${key} of the upkeep interface changed`);
    } else if (!raised) {
      messages.push(`The hash ${key} changed and neither MAJOR nor MINOR increased`);
    }
  }
  return messages;
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { stdout: 'pipe', stderr: 'pipe' });

/**
 * Reads `version.json` at the base commit (`versioning.md` *CI check*).
 *
 * @param base - A git ref of the base commit.
 * @returns The file at the base commit, null when the base commit has no `version.json`, or `'unreadable'`
 * when the base is not a readable commit.
 */
const readBase = (base: string): VersionFile | null | 'unreadable' => {
  if (git('rev-parse', '--verify', '--quiet', `${base}^{commit}`).exitCode !== 0) {
    return 'unreadable';
  }
  if (git('cat-file', '-e', `${base}:version.json`).exitCode !== 0) {
    return null;
  }
  const result = git('show', `${base}:version.json`);
  return result.exitCode === 0 ? (JSON.parse(result.stdout.toString()) as VersionFile) : 'unreadable';
};

/**
 * Tells whether the repo has a release tag (`versioning.md` *Before the first release*).
 *
 * @returns True when `git tag --list 'v*'` lists a tag.
 */
const hasReleaseTag = (): boolean => {
  const result = git('tag', '--list', 'v*');
  if (result.exitCode !== 0) {
    console.error('Cannot list the tags of the repo');
    process.exit(2);
  }
  return result.stdout.toString().trim() !== '';
};

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { base: { type: 'string', default: 'HEAD^' }, print: { type: 'boolean', default: false } },
    allowPositionals: true
  });
  const dir = positionals[0] ?? 'contracts/build/abi';
  const base = values.base;
  if (!existsSync(dir)) {
    console.error(`ABI folder not found: ${dir}`);
    process.exit(2);
  }
  for (const name of ['GameLobby', 'GameTable']) {
    if (!existsSync(join(dir, `${name}.json`))) {
      console.error(`ABI file not found: ${join(dir, `${name}.json`)}`);
      process.exit(2);
    }
  }

  const computed = computeHashes(
    {
      GameLobby: readJson<VersionAbi>(join(dir, 'GameLobby.json')),
      GameTable: readJson<VersionAbi>(join(dir, 'GameTable.json'))
    },
    readFileSync(SCHEMA_PATH, 'utf8')
  );

  if (values.print) {
    console.log(JSON.stringify(computed));
    process.exit(0);
  }

  const previous = readBase(base);
  if (previous === 'unreadable') {
    console.error(`Cannot read the base commit ${base}, so the check cannot compare version.json with it`);
    process.exit(2);
  }
  const released = hasReleaseTag();
  if (!released) {
    console.log('No release tag exists, so the check skips case 2 and case 3');
  }
  const messages = checkVersion(readJson<VersionFile>('version.json'), computed, previous, released);
  for (const message of messages) {
    console.log(message);
  }
  process.exit(messages.length === 0 ? 0 : 1);
}
