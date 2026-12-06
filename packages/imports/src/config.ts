import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, resolve } from 'node:path';

import { parse as parseToml } from 'smol-toml';
import type { TomlTable, TomlValue } from 'smol-toml';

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

export type RoleName = 'app' | 'cli' | 'core' | 'kit' | 'ui';

export interface ProjectConfig {
  root: string;
  modules: ReadonlyMap<string, ModuleRow>;
  roles: ReadonlyMap<RoleName, string>;
}

export type ConfigResult = { ok: true; config: ProjectConfig } | { ok: false; reason: string };

interface RowFields {
  name: string;
  path: string;
  publicFiles: readonly string[];
  imports: readonly string[];
  open: boolean;
}

type RowResult = { ok: true; row: ModuleRow } | { ok: false; reason: string };

type ModulesResult = { ok: true; modules: Map<string, ModuleRow> } | { ok: false; reason: string };

const configFileName = 'stomme.toml';
const schema = 1n;
const rowFields = new Set(['path', 'public', 'imports', 'open']);
const roleNames: readonly RoleName[] = ['app', 'cli', 'core', 'kit', 'ui'];
const sourceFile = /\.(?:cjs|cts|js|jsx|mjs|mts|ts|tsx)$/u;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const refuse = (reason: string): ConfigResult => ({ ok: false, reason });

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

const isTable = (value: unknown): value is TomlTable =>
  isObject(value) && !Array.isArray(value) && Object.getPrototypeOf(value) === null;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const normalizeFolder = (path: string): string => posix.normalize(path).replace(/\/$/u, '');

const hasParentPart = (path: string): boolean => path.split('/').includes('..');

const isProjectRoot = (path: string): boolean => normalizeFolder(path) === '.';

const pathProblem = (name: string, path: string): string | undefined => {
  if (isAbsolute(path)) {
    return `has a module \`${name}\` path \`${path}\` that is absolute; use a path relative to the project root`;
  }

  if (hasParentPart(path)) {
    return `has a module \`${name}\` path \`${path}\` with a \`..\` part; use a path inside the project`;
  }

  return undefined;
};

const rowFieldProblem = (name: string, value: TomlTable): string | undefined => {
  for (const key of Object.keys(value).toSorted()) {
    if (!rowFields.has(key)) {
      return `has a module \`${name}\` with \`${key}\`; read only \`path\`, \`public\`, \`open\`, and \`imports\``;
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

const parseRow = (
  name: string,
  value: TomlValue | undefined,
  moduleNames: ReadonlySet<string>,
): RowResult => {
  if (!isTable(value)) {
    return { ok: false, reason: `has a module \`${name}\` that is not a table` };
  }

  const fieldProblem = rowFieldProblem(name, value);

  if (fieldProblem !== undefined) {
    return { ok: false, reason: fieldProblem };
  }

  const rawPath = value.path;

  if (typeof rawPath !== 'string') {
    return { ok: false, reason: `has a module \`${name}\` without a string \`path\`` };
  }

  const publicFiles = value.public ?? [];

  if (!isStringList(publicFiles)) {
    return {
      ok: false,
      reason: `has a module \`${name}\` with \`public\` that is not a list of strings`,
    };
  }

  const imports = value.imports ?? [];

  if (!isStringList(imports)) {
    return {
      ok: false,
      reason: `has a module \`${name}\` with \`imports\` that is not a list of strings`,
    };
  }

  const open = value.open ?? false;

  if (typeof open !== 'boolean') {
    return { ok: false, reason: `has a module \`${name}\` with \`open\` that is not a boolean` };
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

const parseModules = (value: TomlValue | undefined): ModulesResult => {
  if (value === undefined) {
    return { ok: true, modules: new Map() };
  }

  if (!isTable(value)) {
    return { ok: false, reason: 'has `modules` that is not a table' };
  }

  const names = Object.keys(value).toSorted();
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

const isInsideProject = (path: string): boolean =>
  !isAbsolute(path) && !hasParentPart(path) && !isProjectRoot(path);

const isRoleName = (name: string): name is RoleName => roleNames.some((role) => role === name);

// stomme check reports a malformed `[roles]` table, so this reads only the well-formed entries.
const readRoles = (value: TomlValue | undefined): Map<RoleName, string> => {
  const roles = new Map<RoleName, string>();

  if (!isTable(value)) {
    return roles;
  }

  const entries = Object.entries(value).toSorted(([first], [second]) => (first < second ? -1 : 1));

  for (const [name, path] of entries) {
    if (isRoleName(name) && typeof path === 'string' && isInsideProject(path)) {
      roles.set(name, normalizeFolder(path));
    }
  }

  return roles;
};

const schemaProblem = (table: TomlTable): string | undefined => {
  const value = table.schema;

  if (value === undefined) {
    return `is missing \`schema\`; use \`schema = ${schema}\``;
  }

  if (typeof value !== 'bigint') {
    return `has a \`schema\` that is not an integer; use \`schema = ${schema}\``;
  }

  if (value !== schema) {
    return `has \`schema = ${value}\`; this package reads \`schema = ${schema}\``;
  }

  return undefined;
};

export const parseConfig = (text: string, root: string): ConfigResult => {
  let table: TomlTable;

  try {
    table = parseToml(text, { integersAsBigInt: true });
  } catch (error) {
    return refuse(`is not valid TOML: ${errorMessage(error)}`);
  }

  const schemaRefusal = schemaProblem(table);

  if (schemaRefusal !== undefined) {
    return refuse(schemaRefusal);
  }

  const modules = parseModules(table.modules);

  if (!modules.ok) {
    return modules;
  }

  return { ok: true, config: { root, modules: modules.modules, roles: readRoles(table.roles) } };
};

const fileByDirectory = new Map<string, string | null>();
const parseByFile = new Map<string, { mtimeMs: number; result: ConfigResult }>();

const findConfigFile = (directory: string): string | undefined => {
  const visited: string[] = [];
  let current = resolve(directory);
  let found: string | null | undefined;

  while (found === undefined) {
    const cached = fileByDirectory.get(current);

    if (cached !== undefined) {
      found = cached;

      break;
    }

    visited.push(current);
    const candidate = join(current, configFileName);

    if (existsSync(candidate)) {
      found = candidate;

      break;
    }

    const parent = dirname(current);

    if (parent === current) {
      found = null;

      break;
    }

    current = parent;
  }

  for (const folder of visited) {
    fileByDirectory.set(folder, found ?? null);
  }

  return found ?? undefined;
};

export const findConfig = (directory: string): ConfigResult | undefined => {
  const path = findConfigFile(directory);

  if (path === undefined) {
    return undefined;
  }

  let text: string;

  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    return refuse(`could not read the file: ${errorMessage(error)}`);
  }

  let mtimeMs: number;

  try {
    mtimeMs = statSync(path).mtimeMs;
  } catch {
    return parseConfig(text, dirname(path));
  }

  const cached = parseByFile.get(path);

  if (cached?.mtimeMs === mtimeMs) {
    return cached.result;
  }

  const result = parseConfig(text, dirname(path));

  parseByFile.set(path, { mtimeMs, result });

  return result;
};
