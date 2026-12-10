import { ParseError, parseTOML } from 'toml-eslint-parser';
import type { AST } from 'toml-eslint-parser';

type TomlValue = AST.TOMLValue['value'] | bigint | TomlValue[] | TomlTable;
type TomlTable = Map<string | number, TomlValue>;

const tableAt = (root: TomlTable, keys: readonly (string | number)[]): TomlTable => {
  let table = root;

  for (const key of keys) {
    const value = table.get(key);

    if (value instanceof Map) {
      table = value;
    } else {
      const child: TomlTable = new Map();

      table.set(key, child);

      table = child;
    }
  }

  return table;
};

const keyParts = (key: AST.TOMLKey) =>
  key.keys.map((part) => (part.type === 'TOMLBare' ? part.name : part.value));

const setValue = (table: TomlTable, key: AST.TOMLKey, value: TomlValue): void => {
  const keys = keyParts(key);
  const name = keys.pop();

  if (name === undefined) {
    throw new Error('a TOML key must have at least one part');
  }

  tableAt(table, keys).set(name, value);
};

const readValue = (node: AST.TOMLContentNode): TomlValue => {
  if (node.type === 'TOMLValue') {
    return node.kind === 'integer' ? node.bigint : node.value;
  }

  if (node.type === 'TOMLArray') {
    return node.elements.map(readValue);
  }

  const table: TomlTable = new Map();

  for (const entry of node.body) {
    const value = readValue(entry.value);

    setValue(table, entry.key, value);
  }

  return table;
};

const readTable = (root: TomlTable, node: AST.TOMLTable): void => {
  const table = tableAt(root, node.resolvedKey);

  for (const entry of node.body) {
    const value = readValue(entry.value);

    setValue(table, entry.key, value);
  }
};

const toTable = (entries: Iterable<readonly [string | number, unknown]>) => {
  const object = Object.fromEntries(entries);

  Object.setPrototypeOf(object, null);

  return object;
};

const materialize = (value: TomlValue): unknown => {
  if (value instanceof Map) {
    const first = value.keys().next().value;

    if (typeof first === 'number') {
      return [...value.values()].map(materialize);
    }

    const entries = [...value].map(([key, element]) => [key, materialize(element)] as const);

    return toTable(entries);
  }

  return Array.isArray(value) ? value.map(materialize) : value;
};

const readProgram = (program: AST.TOMLProgram) => {
  const root: TomlTable = new Map();

  for (const entry of program.body[0].body) {
    if (entry.type === 'TOMLTable') {
      readTable(root, entry);
    } else {
      const value = readValue(entry.value);

      setValue(root, entry.key, value);
    }
  }

  const modules = root.get('modules');
  const moduleNames = modules instanceof Map ? [...modules.keys()].map(String) : [];
  const entries = [...root].map(([key, value]) => [key, materialize(value)] as const);

  return { table: toTable(entries), moduleNames };
};

type TomlRead =
  | ({ kind: 'table' } & ReturnType<typeof readProgram>)
  | { kind: 'broken'; reason: string; line: number };

export const readStommeToml = (text: string): TomlRead => {
  const source = text.startsWith('\uFEFF') ? text.slice(1) : text;

  try {
    const program = parseTOML(source, { tomlVersion: '1.1' });

    return { kind: 'table', ...readProgram(program) };
  } catch (error) {
    if (!(error instanceof ParseError)) {
      throw error;
    }

    const sourceLine = source.split('\n')[error.lineNumber - 1]?.trim() ?? '';
    const location = sourceLine === '' ? '' : ` at ${JSON.stringify(sourceLine)}`;
    const reason = `is not valid TOML: ${error.message}${location}`;

    return { kind: 'broken', reason, line: error.lineNumber };
  }
};
