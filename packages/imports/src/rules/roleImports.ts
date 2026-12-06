import { posix } from 'node:path';

import type { ESTree, Rule } from '@oxlint/plugins';

import type { ProjectConfig, RoleName } from '../config.ts';
import { findConfig } from '../config.ts';
import { literalSourceOf } from './importSource.ts';

interface LocatedRole {
  name: RoleName;
  location: string;
}

const roleImports: Readonly<Record<RoleName, readonly RoleName[]>> = {
  core: [],
  kit: [],
  ui: ['core', 'kit'],
  cli: ['core'],
  app: ['cli', 'core', 'kit', 'ui'],
};

const stripExtension = (path: string): string =>
  path.replace(/\.(?:cjs|cts|js|jsx|mjs|mts|ts|tsx)$/u, '');

const isSupportFile = (root: string, path: string): boolean =>
  /\.test\.tsx?$/u.test(path) || posix.relative(root, path).split('/').includes('fixtures');

const locateRoles = (config: ProjectConfig): LocatedRole[] =>
  [...config.roles].map(([name, path]) => ({ name, location: posix.join(config.root, path) }));

const roleOf = (roles: readonly LocatedRole[], path: string): RoleName | undefined =>
  roles
    .filter((role) => path === role.location || path.startsWith(`${role.location}/`))
    .toSorted((first, second) => second.location.length - first.location.length)[0]?.name;

const breaksDirection = (source: RoleName, target: RoleName | undefined) => {
  if (target === undefined || source === target) {
    return false;
  }

  return !roleImports[source].includes(target);
};

const ownRoleOf = (filename: string): { roles: LocatedRole[]; role: RoleName } | undefined => {
  const result = findConfig(posix.dirname(filename));

  if (result === undefined || !result.ok || isSupportFile(result.config.root, filename)) {
    return undefined;
  }

  const roles = locateRoles(result.config);
  const role = roleOf(roles, filename);

  return role === undefined ? undefined : { roles, role };
};

// Only relative imports name a path; an import by package name is not checked.
export const roleImportsRule: Rule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      roleDirection:
        'Role "{{source}}" must not import role "{{target}}". Move the code to a role that "{{source}}" may use.',
    },
  },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const own = ownRoleOf(filename);

    if (own === undefined) {
      return {};
    }

    const check = (node: ESTree.Node, source: ESTree.Expression | null | undefined) => {
      const specifier =
        source === null || source === undefined ? undefined : literalSourceOf(source);

      if (specifier === undefined || !specifier.startsWith('.')) {
        return;
      }

      const targetPath = stripExtension(
        posix.normalize(posix.join(posix.dirname(filename), specifier)),
      );

      const target = roleOf(own.roles, targetPath);

      if (breaksDirection(own.role, target)) {
        context.report({ node, messageId: 'roleDirection', data: { source: own.role, target } });
      }
    };

    return {
      ImportDeclaration(node) {
        check(node, node.source);
      },
      ExportAllDeclaration(node) {
        check(node, node.source);
      },
      ExportNamedDeclaration(node) {
        check(node, node.source);
      },
      ImportExpression(node) {
        check(node, node.source);
      },
      TSImportType(node) {
        check(node, node.source);
      },
    };
  },
};
