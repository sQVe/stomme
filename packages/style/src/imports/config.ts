import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

import {
  hasParentPart,
  isProjectRoot,
  isTable,
  normalizeFolder,
  parseModules,
} from '../moduleTable.ts';
import type { ModuleRow } from '../moduleTable.ts';
import { readStommeToml } from '../stommeToml.ts';

export type RoleName = 'app' | 'cli' | 'core' | 'kit' | 'ui';

export interface ProjectConfig {
  root: string;
  modules: ReadonlyMap<string, ModuleRow>;
  roles: ReadonlyMap<RoleName, string>;
}

export type ConfigResult = { ok: true; config: ProjectConfig } | { ok: false; reason: string };

const configFileName = 'stomme.toml';
const schema = 1n;
const roleNames: readonly RoleName[] = ['app', 'cli', 'core', 'kit', 'ui'];

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const refuse = (reason: string): ConfigResult => ({ ok: false, reason });

const isInsideProject = (path: string): boolean =>
  !isAbsolute(path) && !hasParentPart(path) && !isProjectRoot(path);

const isRoleName = (name: string): name is RoleName => roleNames.some((role) => role === name);

// stomme check reports a malformed `[roles]` table, so this reads only the well-formed entries.
const readRoles = (value: unknown): Map<RoleName, string> => {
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

const schemaProblem = (table: Readonly<Record<string, unknown>>): string | undefined => {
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

const normalizePublicPaths = (row: ModuleRow): ModuleRow => {
  if (row.kind !== 'closed') {
    return row;
  }

  return { ...row, public: row.public.map(normalizeFolder) };
};

export const parseConfig = (text: string, root: string): ConfigResult => {
  const document = readStommeToml(text);

  if (document.kind === 'broken') {
    return refuse(document.reason);
  }

  const { table, moduleNames } = document;
  const schemaRefusal = schemaProblem(table);

  if (schemaRefusal !== undefined) {
    return refuse(schemaRefusal);
  }

  const modules = parseModules(table.modules, moduleNames);

  if (!modules.ok) {
    return modules;
  }

  const entries = [...modules.modules].toSorted(([first], [second]) => (first < second ? -1 : 1));
  const orderedModules = new Map(entries.map(([name, row]) => [name, normalizePublicPaths(row)]));

  return { ok: true, config: { root, modules: orderedModules, roles: readRoles(table.roles) } };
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
