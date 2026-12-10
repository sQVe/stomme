import { isAbsolute, posix } from 'node:path';

interface PublicPath {
  readonly path: string;
  readonly written: string;
}

export type ModuleRow =
  | { kind: 'file'; name: string; path: string; imports: readonly string[] }
  | { kind: 'open'; name: string; path: string; imports: readonly string[] }
  | {
      kind: 'closed';
      name: string;
      path: string;
      public: readonly PublicPath[];
      imports: readonly string[];
    };

interface RowFields {
  name: string;
  path: string;
  publicFiles: readonly string[];
  imports: readonly string[];
  open: boolean;
}

interface InvalidFields {
  ok: false;
  reasons: readonly string[];
}

type FieldsResult = { ok: true; fields: RowFields } | InvalidFields;
type RowResult = { ok: true; row: ModuleRow } | InvalidFields;

type ModulesResult =
  | { ok: true; modules: Map<string, ModuleRow> }
  | { ok: false; reasons: readonly [string, ...string[]] };

const rowFields = new Set(['path', 'public', 'imports', 'open']);

export const sourceExtensions = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'];

export const sourceFileExtension = new RegExp(`\\.(?:${sourceExtensions.join('|')})$`, 'u');

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

export const isTable = (value: unknown): value is Readonly<Record<string, unknown>> =>
  isObject(value) && !Array.isArray(value) && Object.getPrototypeOf(value) === null;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export const normalizeFolder = (path: string): string => posix.normalize(path).replace(/\/$/u, '');

export const hasParentPart = (path: string): boolean => path.split('/').includes('..');

export const isProjectRoot = (path: string): boolean => normalizeFolder(path) === '.';

const pathProblem = (name: string, path: string): string | undefined => {
  if (path.includes('\0')) {
    return `has a module \`${name}\` with a path that contains a NUL byte`;
  }

  if (isAbsolute(path)) {
    return `has a module \`${name}\` path \`${path}\` that is absolute; use a path relative to the project root`;
  }

  if (hasParentPart(path)) {
    return `has a module \`${name}\` path \`${path}\` with a \`..\` part; use a path inside the project`;
  }

  return undefined;
};

const rowFieldProblems = (name: string, value: Readonly<Record<string, unknown>>): string[] => {
  const keys = Object.keys(value).toSorted();
  const unknownFields = keys.filter((key) => !rowFields.has(key));

  return unknownFields.map(
    (key) =>
      `has a module \`${name}\` with \`${key}\` at \`modules.${name}.${key}\`. Read only \`path\`, \`public\`, \`open\`, and \`imports\`.`,
  );
};

const rowPathProblems = ({ name, path, publicFiles }: RowFields): string[] => {
  const paths = [path, ...publicFiles];
  const refusals = paths.map((modulePath) => pathProblem(name, modulePath));
  const problems = refusals.filter((problem) => problem !== undefined);

  if (isProjectRoot(path)) {
    problems.unshift(
      `has a module \`${name}\` whose path \`${path}\` is the project root. Use a file or folder inside the project.`,
    );
  }

  return problems;
};

const rowImportProblems = (
  { name, imports }: RowFields,
  moduleNames: ReadonlySet<string>,
): string[] => {
  const unknownImports = imports.filter((target) => !moduleNames.has(target));

  return unknownImports.map(
    (target) =>
      `has a module \`${name}\` that imports \`${target}\`, which has no \`[modules.${target}]\` row`,
  );
};

const publicPathOf = (written: string): PublicPath => {
  const normalizedPath = normalizeFolder(written);
  const path = normalizedPath === '.' ? '' : normalizedPath;

  return { path, written };
};

const rowOf = ({ name, path, publicFiles, imports, open }: RowFields): ModuleRow => {
  const normalizedPath = normalizeFolder(path);

  if (sourceFileExtension.test(normalizedPath)) {
    return { kind: 'file', name, path: normalizedPath, imports };
  }

  if (open) {
    return { kind: 'open', name, path: normalizedPath, imports };
  }

  const publicPaths = publicFiles.map(publicPathOf);

  return { kind: 'closed', name, path: normalizedPath, public: publicPaths, imports };
};

const rowShapeProblems = (
  row: ModuleRow,
  { name, path, publicFiles, open }: RowFields,
): string[] => {
  const problems: string[] = [];
  const hasPublic = publicFiles.length > 0;

  if (row.kind === 'file' && hasPublic) {
    problems.push(
      `has a module \`${name}\` for the file \`${path}\` with \`public\`. Only a folder row lists public files.`,
    );
  }

  if (row.kind === 'file' && open) {
    problems.push(
      `has a module \`${name}\` for the file \`${path}\` with \`open\`. Only a folder row can be open.`,
    );
  }

  if (row.kind === 'open' && hasPublic) {
    problems.push(
      `has a module \`${name}\` with both \`open\` and \`public\`. An open row makes every file public.`,
    );
  }

  return problems;
};

const parseList = (name: string, field: 'public' | 'imports', rawValue: unknown) => {
  const values = rawValue ?? [];

  if (!isStringList(values)) {
    const reason = `has a module \`${name}\` with \`${field}\` that is not a list of strings at \`modules.${name}.${field}\``;

    return { ok: false, reason } as const;
  }

  return { ok: true, values } as const;
};

const parseFields = (name: string, value: unknown): FieldsResult => {
  if (!isTable(value)) {
    return { ok: false, reasons: [`has a module \`${name}\` that is not a table`] };
  }

  const path = value.path;
  const publicList = parseList(name, 'public', value.public);
  const importList = parseList(name, 'imports', value.imports);
  const open = value.open ?? false;

  const invalidPath = typeof path !== 'string';
  const invalidOpen = typeof open !== 'boolean';
  const invalidList = !publicList.ok || !importList.ok;
  const reasons = rowFieldProblems(name, value);

  if (invalidPath) {
    reasons.push(`has a module \`${name}\` without a string \`path\` at \`modules.${name}.path\``);
  }

  if (!publicList.ok) {
    reasons.push(publicList.reason);
  }

  if (!importList.ok) {
    reasons.push(importList.reason);
  }

  if (invalidOpen) {
    reasons.push(
      `has a module \`${name}\` with \`open\` that is not a boolean at \`modules.${name}.open\``,
    );
  }

  const invalidFields = invalidPath || invalidList || invalidOpen;

  if (invalidFields || reasons.length > 0) {
    return { ok: false, reasons };
  }

  const fields = { name, path, publicFiles: publicList.values, imports: importList.values, open };

  return { ok: true, fields };
};

const parseRow = (name: string, value: unknown, moduleNames: ReadonlySet<string>): RowResult => {
  const parsed = parseFields(name, value);

  if (!parsed.ok) {
    return parsed;
  }

  const { fields } = parsed;
  const row = rowOf(fields);

  const reasons = [
    ...rowShapeProblems(row, fields),
    ...rowPathProblems(fields),
    ...rowImportProblems(fields, moduleNames),
  ];

  return reasons.length === 0 ? { ok: true, row } : { ok: false, reasons };
};

export const parseModules = (value: unknown, names: readonly string[]): ModulesResult => {
  if (value === undefined) {
    return { ok: true, modules: new Map() };
  }

  if (!isTable(value)) {
    return { ok: false, reasons: ['has `modules` that is not a table'] };
  }

  const moduleNames = new Set(names);
  const modules = new Map<string, ModuleRow>();
  const reasons: string[] = [];

  for (const name of names) {
    const result = parseRow(name, value[name], moduleNames);

    if (result.ok) {
      modules.set(name, result.row);
    } else {
      reasons.push(...result.reasons);
    }
  }

  const [first, ...rest] = reasons;

  return first === undefined ? { ok: true, modules } : { ok: false, reasons: [first, ...rest] };
};
