import { isAbsolute } from 'node:path';

import { layerSetProblems } from '../layer/layer.ts';
import { parseModules } from '../moduleTable/moduleTable.ts';
import type { ModuleRow } from '../moduleTable/moduleTable.ts';
import { hasParentPart, isInsideFolder, normalizePath } from '../projectPath.ts';
import { isRule } from '../rule/rule.ts';
import type { Rule } from '../rule/rule.ts';
import { readStommeToml } from '../stommeToml.ts';
import { decodeConfigFile } from './schema.ts';
import type { ConfigFile } from './schema.ts';

export interface Violation {
  readonly path: string;
  readonly rule: Rule;
  readonly key: string;
}

// A file that may be longer than the shared limit, up to its own number of lines.
export interface LargeFile {
  readonly path: string;
  readonly lines: number;
}

export interface Config {
  readonly fullCheck: ConfigFile['full_check'];
  readonly layers: readonly string[];
  readonly roles: Readonly<Record<string, string>>;
  readonly violations: readonly Violation[];
  readonly largeFiles: readonly LargeFile[];
  readonly extraDocs: readonly string[];
  readonly modules: readonly ModuleRow[];
}

export type ParsedConfig =
  | { readonly kind: 'valid'; readonly config: Config }
  | { readonly kind: 'broken'; readonly reasons: readonly string[]; readonly line?: number };

export type ConfigViolation = NonNullable<ConfigFile['violations']>[number];

export const docsFolder = 'docs';
export const syncedFolder = 'docs/stomme';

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

// A path in another spelling would never match a file, so the entry would look stale.
const largeFileProblems = (paths: readonly string[]): string[] => {
  const seen = new Set<string>();
  const problems: string[] = [];

  for (const path of paths) {
    const isPlain = path !== '' && normalizePath(path) === path;

    if (!isPlain || hasParentPart(path)) {
      problems.push(
        `has a \`large_files\` path \`${path}\` that is not a plain path from the project root`,
      );
    } else if (seen.has(path)) {
      problems.push(`has the \`large_files\` path \`${path}\` twice`);
    }

    seen.add(path);
  }

  return problems;
};

const violationsOf = (violations: NonNullable<ConfigFile['violations']>): Violation[] =>
  violations.flatMap(({ path, rule, key }) => (isRule(rule) ? [{ path, rule, key }] : []));

export const parseConfig = (text: string): ParsedConfig => {
  const toml = readStommeToml(text);

  if (toml.kind === 'broken') {
    return { kind: 'broken', reasons: [toml.reason], line: toml.line };
  }

  const decoded = decodeConfigFile(toml.table);
  const modules = parseModules(toml.table.modules, toml.moduleNames);

  if (decoded.kind === 'mismatch') {
    const reasons = modules.ok ? decoded.reasons : [...decoded.reasons, ...modules.reasons];

    return { kind: 'broken', reasons };
  }

  const { layers: listedLayers = [], roles = {}, violations = [] } = decoded.file;
  const extraDocs = decoded.file.exceptions?.extra_docs ?? [];
  const largeFiles = decoded.file.large_files ?? [];
  const extraDocProblems = extraDocs.map((path) => extraDocProblem(path));

  const reasons = [
    ...layerSetProblems(listedLayers),
    ...violationProblems(violations),
    ...largeFileProblems(largeFiles.map(({ path }) => path)),
    ...extraDocProblems.filter((problem) => problem !== undefined),
  ];

  if (!modules.ok) {
    return { kind: 'broken', reasons: [...reasons, ...modules.reasons] };
  }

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
      largeFiles: largeFiles.map(({ path, lines }) => ({ path, lines: Number(lines) })),
      extraDocs: extraDocs.map((path) => normalizePath(path)),
      modules: [...modules.modules.values()],
    },
  };
};
