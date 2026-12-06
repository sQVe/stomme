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

const pathProblem = (root: string, name: string, path: string) =>
  Effect.gen(function* () {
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

const folderProblem = (name: string, path: string): Problem | undefined => {
  const normalized = normalizePath(path);
  const folder = normalized.split('/').at(-1) ?? '';

  if (folder === name || folder.endsWith(`-${name}`)) {
    return undefined;
  }

  return {
    rule: 'role-folder',
    path: normalized,
    message: `gives role \`${name}\` the folder \`${normalized}\`; name the folder \`${name}\` or end it with \`-${name}\``,
    key: `${name}:${folder}`,
  };
};

const roleProblem = (root: string, name: string, path: string) =>
  Effect.gen(function* () {
    if (!isRole(name)) {
      const message = `names the unknown role \`${name}\`; the roles are ${roleList}`;

      return { rule: 'role-name', path: configFile, message } satisfies Problem;
    }

    const message = yield* pathProblem(root, name, path);

    if (message !== undefined) {
      return { rule: 'role-path', path: configFile, message } satisfies Problem;
    }

    return folderProblem(name, path);
  });

const byRoleName = ([first]: readonly [string, string], [second]: readonly [string, string]) =>
  first < second ? -1 : 1;

export const checkRoles = (
  root: string,
  paths: Readonly<Record<string, string>>,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const entries = Object.entries(paths).toSorted(byRoleName);
    const checks = entries.map(([name, path]) => roleProblem(root, name, path));
    const problems = yield* Effect.all(checks);

    return problems.filter((problem) => problem !== undefined);
  });
