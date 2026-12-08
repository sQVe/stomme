import { isAbsolute } from 'node:path';

import { parse as parseToml, TomlError } from 'smol-toml';

import { layerSetProblems } from '../layer.ts';
import { hasParentPart, isInsideFolder, normalizePath } from '../projectPath.ts';
import { isRule } from '../rule.ts';
import type { Rule } from '../rule.ts';
import { decodeConfigFile } from './schema.ts';
import type { ConfigFile } from './schema.ts';

export interface Violation {
  readonly path: string;
  readonly rule: Rule;
  readonly key: string;
}

export type ModuleRow =
  | { readonly kind: 'file'; readonly name: string; readonly path: string }
  | { readonly kind: 'open'; readonly name: string; readonly path: string }
  | {
      readonly kind: 'closed';
      readonly name: string;
      readonly path: string;
      readonly public: readonly string[];
    };

export interface Config {
  readonly fullCheck: ConfigFile['full_check'];
  readonly layers: readonly string[];
  readonly roles: Readonly<Record<string, string>>;
  readonly violations: readonly Violation[];
  readonly extraDocs: readonly string[];
  readonly modules: readonly ModuleRow[];
}

export type ParsedConfig =
  | { readonly kind: 'valid'; readonly config: Config }
  | { readonly kind: 'broken'; readonly reasons: readonly string[]; readonly line?: number };

type TomlRead =
  | { readonly kind: 'table'; readonly table: unknown }
  | { readonly kind: 'broken'; readonly reasons: readonly string[]; readonly line: number };

type ModuleRowFile = NonNullable<ConfigFile['modules']>[string];

export type ConfigViolation = NonNullable<ConfigFile['violations']>[number];

export const docsFolder = 'docs';
export const syncedFolder = 'docs/stomme';

export const readToml = (text: string): TomlRead => {
  try {
    return { kind: 'table', table: parseToml(text, { integersAsBigInt: true }) };
  } catch (error) {
    if (!(error instanceof TomlError)) {
      throw error;
    }

    const [summary = ''] = error.message.split('\n');

    return { kind: 'broken', reasons: [`is not valid TOML: ${summary}`], line: error.line };
  }
};

export const violationIdentity = ({ path, rule, key }: ConfigViolation): string =>
  JSON.stringify([path, rule, key]);

const violationProblems = (violations: readonly ConfigViolation[]) => {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const { path, rule, key } of violations) {
    const entry = violationIdentity({ path, rule, key });

    if (!isRule(rule)) {
      problems.push(
        `has a \`violations\` entry for \`${path}\` with key \`${key}\` whose rule \`${rule}\` is unknown`,
      );
    } else if (seen.has(entry)) {
      problems.push(
        `has the \`violations\` entry for \`${path}\` with rule \`${rule}\` and key \`${key}\` twice`,
      );
    }

    seen.add(entry);
  }

  return problems;
};

const modulePathProblem = (name: string, path: string) => {
  if (isAbsolute(path)) {
    return `has a module \`${name}\` path \`${path}\` that is absolute; use a path relative to the project root`;
  }

  if (hasParentPart(path)) {
    return `has a module \`${name}\` path \`${path}\` with a \`..\` part; use a path inside the project`;
  }

  return undefined;
};

export const sourceExtensions = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'];

const sourceFile = new RegExp(`\\.(?:${sourceExtensions.join('|')})$`, 'u');

const isFileRow = (row: ModuleRowFile) => sourceFile.test(normalizePath(row.path));

const rowShapeProblems = (name: string, row: ModuleRowFile) => {
  const hasPublic = (row.public ?? []).length > 0;
  const problems: string[] = [];

  if (isFileRow(row) && hasPublic) {
    problems.push(
      `has a module \`${name}\` for the file \`${row.path}\` with \`public\`; only a folder row lists public files`,
    );
  }

  if (isFileRow(row) && row.open === true) {
    problems.push(
      `has a module \`${name}\` for the file \`${row.path}\` with \`open\`; only a folder row can be open`,
    );
  }

  if (!isFileRow(row) && row.open === true && hasPublic) {
    problems.push(
      `has a module \`${name}\` with both \`open\` and \`public\`; an open row makes every file public`,
    );
  }

  return problems;
};

const moduleProblems = (modules: NonNullable<ConfigFile['modules']>) => {
  const problems: string[] = [];

  for (const [name, row] of Object.entries(modules)) {
    problems.push(...rowShapeProblems(name, row));

    if (normalizePath(row.path) === '') {
      problems.push(
        `has a module \`${name}\` whose path \`${row.path}\` is the project root; use a file or folder inside the project`,
      );
    }

    const paths = [row.path, ...(row.public ?? [])];
    const pathProblems = paths.map((path) => modulePathProblem(name, path));
    const unknownImports = (row.imports ?? []).filter((target) => !Object.hasOwn(modules, target));

    problems.push(...pathProblems.filter((problem) => problem !== undefined));

    for (const target of unknownImports) {
      problems.push(
        `has a module \`${name}\` that imports \`${target}\`, which has no \`[modules.${target}]\` row`,
      );
    }
  }

  return problems;
};

const extraDocProblem = (path: string) => {
  if (isAbsolute(path)) {
    return `has an \`extra_docs\` path \`${path}\` that is absolute; use a path under \`${docsFolder}/\``;
  }

  if (hasParentPart(path)) {
    return `has an \`extra_docs\` path \`${path}\` with a \`..\` part; use a path under \`${docsFolder}/\``;
  }

  const normalized = normalizePath(path);

  if (!normalized.startsWith(`${docsFolder}/`)) {
    return `has an \`extra_docs\` path \`${path}\` outside \`${docsFolder}/\`; use a path under \`${docsFolder}/\``;
  }

  if (isInsideFolder(normalized, syncedFolder)) {
    return `has an \`extra_docs\` path \`${path}\` inside \`${syncedFolder}/\`; synced files are not exceptions`;
  }

  return undefined;
};

const moduleRowOf = (name: string, row: ModuleRowFile): ModuleRow => {
  const path = normalizePath(row.path);

  if (isFileRow(row)) {
    return { kind: 'file', name, path };
  }

  if (row.open === true) {
    return { kind: 'open', name, path };
  }

  return {
    kind: 'closed',
    name,
    path,
    public: (row.public ?? []).map((file) => normalizePath(file)),
  };
};

const modulesOf = (modules: NonNullable<ConfigFile['modules']>): ModuleRow[] =>
  Object.entries(modules)
    .map(([name, row]) => moduleRowOf(name, row))
    .toSorted((first, second) => (first.name < second.name ? -1 : 1));

const violationsOf = (violations: NonNullable<ConfigFile['violations']>): Violation[] =>
  violations.flatMap(({ path, rule, key }) => (isRule(rule) ? [{ path, rule, key }] : []));

export const parseConfig = (text: string): ParsedConfig => {
  const toml = readToml(text);

  if (toml.kind === 'broken') {
    return toml;
  }

  const decoded = decodeConfigFile(toml.table);

  if (decoded.kind === 'mismatch') {
    return { kind: 'broken', reasons: decoded.reasons };
  }

  const { layers: listedLayers = [], roles = {}, violations = [], modules = {} } = decoded.file;
  const extraDocs = decoded.file.exceptions?.extra_docs ?? [];
  const extraDocProblems = extraDocs.map((path) => extraDocProblem(path));

  const reasons = [
    ...layerSetProblems(listedLayers),
    ...violationProblems(violations),
    ...moduleProblems(modules),
    ...extraDocProblems.filter((problem) => problem !== undefined),
  ];

  if (reasons.length > 0) {
    return { kind: 'broken', reasons };
  }

  return {
    kind: 'valid',
    config: {
      fullCheck: decoded.file.full_check,
      layers: listedLayers.toSorted(),
      roles: { ...roles },
      violations: violationsOf(violations),
      extraDocs: extraDocs.map((path) => normalizePath(path)),
      modules: modulesOf(modules),
    },
  };
};
