import { isAbsolute, join } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { configFile } from './config/config.ts';
import { pathKind, resolvesInside } from './pathKind.ts';
import type { Problem } from './problem.ts';
import { hasParentPart, normalizePath } from './projectPath.ts';

export const roles = ['core', 'ui', 'kit', 'app', 'cli'] as const;

const roleNames = new Set<string>(roles);
const roleList = new Intl.ListFormat('en').format(roles.map((role) => `\`${role}\``));

export const isRole = (name: string): name is (typeof roles)[number] => roleNames.has(name);

const pathShapeProblem = (name: string, path: string) => {
  if (path === '') {
    return `gives role \`${name}\` an empty path; use an existing folder inside the project`;
  }

  if (normalizePath(path) === '') {
    return `gives role \`${name}\` the path \`${path}\`, which is the project root; use a folder inside the project`;
  }

  if (isAbsolute(path)) {
    return `gives role \`${name}\` the absolute path \`${path}\`; use a path inside the project`;
  }

  if (hasParentPart(path)) {
    return `gives role \`${name}\` the path \`${path}\` with a \`..\` part; use a path inside the project`;
  }

  return undefined;
};

const pathProblem = Effect.fn('pathProblem')(function* (root: string, name: string, path: string) {
  const shapeProblem = pathShapeProblem(name, path);

  if (shapeProblem !== undefined) {
    return shapeProblem;
  }

  const folder = join(root, path);

  if ((yield* pathKind(folder)) !== 'directory') {
    return `gives role \`${name}\` the path \`${path}\`, which is not an existing folder`;
  }

  if (!(yield* resolvesInside(folder, root))) {
    return `gives role \`${name}\` the path \`${path}\`, which resolves outside the project`;
  }

  return undefined;
});

const roleProblem = Effect.fn('roleProblem')(function* (root: string, name: string, path: string) {
  if (!isRole(name)) {
    const message = `names the unknown role \`${name}\`; the roles are ${roleList}`;

    return { rule: 'role-name', path: configFile, message } satisfies Problem;
  }

  const message = yield* pathProblem(root, name, path);

  if (message === undefined) {
    return undefined;
  }

  return { rule: 'role-path', path: configFile, message } satisfies Problem;
});

const byRoleName = ([first]: readonly [string, string], [second]: readonly [string, string]) =>
  first < second ? -1 : 1;

const sharedFolderProblems = (entries: readonly (readonly [string, string])[]): Problem[] => {
  const namesByFolder = new Map<string, string[]>();

  for (const [name, path] of entries) {
    const folder = normalizePath(path);
    const names = namesByFolder.get(folder) ?? [];

    names.push(name);
    namesByFolder.set(folder, names);
  }

  const shared = [...namesByFolder].filter(([folder, names]) => folder !== '' && names.length > 1);

  return shared.map(([folder, names]) => {
    const roleNamesText = new Intl.ListFormat('en').format(names.map((name) => `\`${name}\``));
    const message = `gives roles ${roleNamesText} the same folder \`${folder}\`; give each role its own folder`;

    return { rule: 'role-path', path: configFile, message, key: folder } satisfies Problem;
  });
};

export const checkRoles = Effect.fn('checkRoles')(function* (
  root: string,
  paths: Readonly<Record<string, string>>,
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const entries = Object.entries(paths).toSorted(byRoleName);
  const checks = entries.map(([name, path]) => roleProblem(root, name, path));
  const problems = yield* Effect.all(checks);

  const pathProblems = problems.filter((problem) => problem !== undefined);
  const validEntries = entries.filter((_entry, index) => problems[index] === undefined);

  return [...pathProblems, ...sharedFolderProblems(validEntries)];
});
