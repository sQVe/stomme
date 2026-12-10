import { isAbsolute, posix } from 'node:path';

export type ModuleRow =
  | { kind: 'file'; name: string; path: string; imports: readonly string[] }
  | { kind: 'open'; name: string; path: string; imports: readonly string[] }
  | {
      kind: 'closed';
      name: string;
      path: string;
      public: readonly string[];
      imports: readonly string[];
    };

interface RowFields {
  name: string;
  path: string;
  publicFiles: readonly string[];
  imports: readonly string[];
  open: boolean;
}

type RowResult = { ok: true; row: ModuleRow } | { ok: false; reason: string };

type ModulesResult = { ok: true; modules: Map<string, ModuleRow> } | { ok: false; reason: string };

const rowFields = new Set(['path', 'public', 'imports', 'open']);

export const sourceExtensions = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'];

const sourceFile = new RegExp(`\\.(?:${sourceExtensions.join('|')})$`, 'u');

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

export const isTable = (value: unknown): value is Readonly<Record<string, unknown>> =>
  isObject(value) && !Array.isArray(value) && Object.getPrototypeOf(value) === null;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export const normalizeFolder = (path: string): string => posix.normalize(path).replace(/\/$/u, '');

export const hasParentPart = (path: string): boolean => path.split('/').includes('..');

export const isProjectRoot = (path: string): boolean => normalizeFolder(path) === '.';

const pathProblem = (name: string, path: string): string | undefined => {
  if (isAbsolute(path)) {
    return `has a module \`${name}\` path \`${path}\` that is absolute; use a path relative to the project root`;
  }

  if (hasParentPart(path)) {
    return `has a module \`${name}\` path \`${path}\` with a \`..\` part; use a path inside the project`;
  }

  return undefined;
};

const rowFieldProblem = (
  name: string,
  value: Readonly<Record<string, unknown>>,
): string | undefined => {
  for (const key of Object.keys(value).toSorted()) {
    if (!rowFields.has(key)) {
      return `has a module \`${name}\` with \`${key}\` at \`modules.${name}.${key}\`; read only \`path\`, \`public\`, \`open\`, and \`imports\``;
    }
  }

  return undefined;
};

const rowPathProblem = (
  name: string,
  rowPath: string,
  publicFiles: readonly string[],
): string | undefined => {
  if (isProjectRoot(rowPath)) {
    return `has a module \`${name}\` whose path \`${rowPath}\` is the project root; use a file or folder inside the project`;
  }

  for (const path of [rowPath, ...publicFiles]) {
    if (path.includes('\0')) {
      return `has a module \`${name}\` with a path that contains a NUL byte`;
    }

    const problem = pathProblem(name, path);

    if (problem !== undefined) {
      return problem;
    }
  }

  return undefined;
};

const rowImportProblem = (
  name: string,
  imports: readonly string[],
  moduleNames: ReadonlySet<string>,
): string | undefined => {
  for (const target of imports) {
    if (!moduleNames.has(target)) {
      return `has a module \`${name}\` that imports \`${target}\`, which has no \`[modules.${target}]\` row`;
    }
  }

  return undefined;
};

const fileRowOf = ({ name, path, publicFiles, imports, open }: RowFields): RowResult => {
  if (publicFiles.length > 0) {
    return {
      ok: false,
      reason: `has a module \`${name}\` for the file \`${path}\` with \`public\`; only a folder row lists public files`,
    };
  }

  if (open) {
    return {
      ok: false,
      reason: `has a module \`${name}\` for the file \`${path}\` with \`open\`; only a folder row can be open`,
    };
  }

  return { ok: true, row: { kind: 'file', name, path, imports } };
};

const rowOf = (fields: RowFields): RowResult => {
  const { name, path, publicFiles, imports, open } = fields;

  if (sourceFile.test(path)) {
    return fileRowOf(fields);
  }

  if (!open) {
    const normalizedPublic = publicFiles.map((file) => normalizeFolder(file));

    return { ok: true, row: { kind: 'closed', name, path, public: normalizedPublic, imports } };
  }

  if (publicFiles.length > 0) {
    return {
      ok: false,
      reason: `has a module \`${name}\` with both \`open\` and \`public\`; an open row makes every file public`,
    };
  }

  return { ok: true, row: { kind: 'open', name, path, imports } };
};

const parseRow = (name: string, value: unknown, moduleNames: ReadonlySet<string>): RowResult => {
  if (!isTable(value)) {
    return { ok: false, reason: `has a module \`${name}\` that is not a table` };
  }

  const fieldProblem = rowFieldProblem(name, value);

  if (fieldProblem !== undefined) {
    return { ok: false, reason: fieldProblem };
  }

  const rawPath = value.path;

  if (typeof rawPath !== 'string') {
    return {
      ok: false,
      reason: `has a module \`${name}\` without a string \`path\` at \`modules.${name}.path\``,
    };
  }

  const publicFiles = value.public ?? [];

  if (!isStringList(publicFiles)) {
    return {
      ok: false,
      reason: `has a module \`${name}\` with \`public\` that is not a list of strings at \`modules.${name}.public\``,
    };
  }

  const imports = value.imports ?? [];

  if (!isStringList(imports)) {
    return {
      ok: false,
      reason: `has a module \`${name}\` with \`imports\` that is not a list of strings at \`modules.${name}.imports\``,
    };
  }

  const open = value.open ?? false;

  if (typeof open !== 'boolean') {
    return {
      ok: false,
      reason: `has a module \`${name}\` with \`open\` that is not a boolean at \`modules.${name}.open\``,
    };
  }

  const pathRefusal = rowPathProblem(name, rawPath, publicFiles);

  if (pathRefusal !== undefined) {
    return { ok: false, reason: pathRefusal };
  }

  const importProblem = rowImportProblem(name, imports, moduleNames);

  if (importProblem !== undefined) {
    return { ok: false, reason: importProblem };
  }

  const path = normalizeFolder(rawPath);

  return rowOf({ name, path, publicFiles, imports, open });
};

export const parseModules = (value: unknown, names: readonly string[]): ModulesResult => {
  if (value === undefined) {
    return { ok: true, modules: new Map() };
  }

  if (!isTable(value)) {
    return { ok: false, reason: 'has `modules` that is not a table' };
  }

  const moduleNames = new Set(names);
  const modules = new Map<string, ModuleRow>();

  for (const name of names) {
    const result = parseRow(name, value[name], moduleNames);

    if (!result.ok) {
      return result;
    }

    modules.set(name, result.row);
  }

  return { ok: true, modules };
};
