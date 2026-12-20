// Finds the functions that a contract can call, so that the mutation report can drop the surviving
// mutants in shared code that the contract does not call (`docs/specs/testing.md` *Mutation testing*).
// The search reads names, not types: a function is reachable when a reachable body holds its name
// as a whole word. A call holds the name, and so does a function that a body passes as a value, for
// example `randomPick` in `GameTable.tolk`. So the result can hold too many functions, but never
// too few.
import { readFileSync } from 'node:fs';

import { importClosure } from './source-search';

/** One function definition of a Tolk file. Lines count from 1. The span includes both ends. */
export interface FunctionSpan {
  /** `name`, or `Type.name` for a method. */
  readonly key: string;
  /** The name that a call uses. */
  readonly name: string;
  readonly getter: boolean;
  readonly start: number;
  readonly end: number;
}

const DEFINITION = /^(get\s+)?fun\s+(?:([A-Za-z_]\w*)(?:<[^>]*>)?\.)?([A-Za-z_]\w*)/;
// `acton fmt` indents each body line. A line at column 0 starts the next declaration, except the
// `}` that closes a body and the `)` that closes a parameter list on its own line.
const DECLARATION_START = /^[^\s})]/;
const ROOTS = new Set(['onInternalMessage', 'onBouncedMessage']);

// A Tolk name holds only letters, digits and `_`. A method use has a `.` before the name.
const usePattern = (name: string): RegExp => new RegExp(`(?<!\\w)${name}(?!\\w)`);

/**
 * Finds each function definition of a Tolk file that `acton fmt` formats.
 *
 * @param text - The text of the file.
 * @returns The span of each `fun` and `get fun` definition, from its `fun` line to the line before the next declaration.
 */
export const functionSpans = (text: string): FunctionSpan[] => {
  const lines = text.split('\n');
  const spans: FunctionSpan[] = [];
  let open: Omit<FunctionSpan, 'end'> | null = null;
  const close = (end: number): void => {
    if (open !== null) {
      spans.push({ ...open, end });
      open = null;
    }
  };
  lines.forEach((line, index) => {
    if (!DECLARATION_START.test(line)) {
      return;
    }
    close(index);
    const match = DEFINITION.exec(line);
    if (match) {
      const name = match[3] ?? '';
      open = {
        key: match[2] === undefined ? name : `${match[2]}.${name}`,
        name,
        getter: match[1] !== undefined,
        start: index + 1
      };
    }
  });
  close(lines.length);
  return spans;
};

/**
 * Finds the functions that a contract can call.
 *
 * The roots are `onInternalMessage`, `onBouncedMessage` and each `get fun` of the contract file.
 * The search reads each file of `importClosure`.
 * @throws When `importClosure` throws.
 *
 * @param contractFile - The contract file, for example `contracts/contracts/GameTable.tolk`.
 * @returns The key of each reachable function: `name`, or `Type.name` for a method.
 */
export const reachableFunctions = (contractFile: string): Set<string> => {
  const [entry, ...modules] = importClosure(contractFile);
  const definitions = [entry, ...modules].flatMap((file) => {
    const lines = readFileSync(file ?? '', 'utf8').split('\n');
    return functionSpans(lines.join('\n')).map((span) => ({
      span,
      root: file === entry && (span.getter || ROOTS.has(span.key)),
      body: lines.slice(span.start - 1, span.end).join('\n')
    }));
  });

  const reachable = new Set<string>();
  const pending = definitions.filter((definition) => definition.root);
  for (const definition of pending) {
    reachable.add(definition.span.key);
  }
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { body } = next;
    for (const definition of definitions) {
      if (!reachable.has(definition.span.key) && usePattern(definition.span.name).test(body)) {
        reachable.add(definition.span.key);
        pending.push(definition);
      }
    }
  }
  return reachable;
};
