import { existsSync } from 'node:fs';
import { posix } from 'node:path';

import type { ESTree, Rule } from '@oxlint/plugins';

import type { ModuleRow, ProjectConfig, RoleName } from '../config.ts';
import { findConfig } from '../config.ts';

interface LocatedModule {
  row: ModuleRow;
  entry: string;
  location: string;
  isFolder: boolean;
}

interface LocatedRole {
  name: RoleName;
  location: string;
}

const stripExtension = (path: string): string =>
  path.replace(/\.(?:cjs|cts|js|jsx|mjs|mts|ts|tsx)$/, '');

const packageRoots = new Map<string, string | undefined>();

const packageRootOf = (directory: string): string | undefined => {
  if (packageRoots.has(directory)) {
    return packageRoots.get(directory);
  }

  const parent = posix.dirname(directory);
  let found: string | undefined;

  if (existsSync(posix.join(directory, 'package.json'))) {
    found = directory;
  } else if (parent !== directory) {
    found = packageRootOf(parent);
  }

  packageRoots.set(directory, found);

  return found;
};

const sourceRootOf = (path: string): string | undefined => {
  const packageRoot = packageRootOf(posix.dirname(path));

  if (packageRoot !== undefined) {
    return path.startsWith(`${packageRoot}/src/`) ? `${packageRoot}/src` : undefined;
  }

  const segments = path.split('/');
  const index = segments.lastIndexOf('src');

  return index === -1 ? undefined : segments.slice(0, index + 1).join('/');
};

const isSupportFile = (sourceRoot: string, path: string): boolean => {
  if (/\.test\.tsx?$/.test(path)) {
    return true;
  }

  const relative = path.slice(sourceRoot.length + 1);

  return relative.split('/').slice(0, -1).includes('fixtures');
};

const locateModule = (config: ProjectConfig, row: ModuleRow): LocatedModule => {
  const location = stripExtension(posix.join(config.root, row.path));

  if (row.kind === 'file') {
    return { row, entry: location, location, isFolder: false };
  }

  return { row, entry: posix.join(location, posix.basename(location)), location, isFolder: true };
};

const locateModules = (config: ProjectConfig): LocatedModule[] =>
  [...config.modules.values()].map((row) => locateModule(config, row));

const containsPath = (module: LocatedModule, path: string): boolean =>
  module.isFolder
    ? path === module.location || path.startsWith(`${module.location}/`)
    : path === module.location;

const moduleOf = (modules: readonly LocatedModule[], path: string): LocatedModule | undefined =>
  modules
    .filter((module) => containsPath(module, path))
    .toSorted((first, second) => second.location.length - first.location.length)[0];

const isPublicPath = (config: ProjectConfig, module: LocatedModule, path: string): boolean => {
  if (module.row.kind !== 'closed') {
    return true;
  }

  const publicFiles = module.row.public.map((file) =>
    stripExtension(posix.normalize(posix.join(config.root, file))),
  );

  return path === module.entry || publicFiles.includes(path);
};

const roleImports: Readonly<Record<RoleName, readonly RoleName[]>> = {
  core: [],
  kit: [],
  ui: ['core', 'kit'],
  cli: ['core'],
  app: ['cli', 'core', 'kit', 'ui'],
};

const locateRoles = (config: ProjectConfig): LocatedRole[] =>
  [...config.roles].map(([name, path]) => ({ name, location: posix.join(config.root, path) }));

const roleOf = (roles: readonly LocatedRole[], path: string): RoleName | undefined =>
  roles
    .filter((role) => path.startsWith(`${role.location}/`))
    .toSorted((first, second) => second.location.length - first.location.length)[0]?.name;

const breaksRoleDirection = (source: RoleName | undefined, target: RoleName | undefined) => {
  if (source === undefined || target === undefined || source === target) {
    return false;
  }

  return !roleImports[source].includes(target);
};

const allowedTargetsOf = (
  config: ProjectConfig,
  ownModule: LocatedModule | undefined,
): Set<string> => {
  const importedNames = new Set<string>();

  for (const row of config.modules.values()) {
    for (const target of row.imports) {
      importedNames.add(target);
    }
  }

  const allowedTargets = new Set<string>();

  if (ownModule !== undefined) {
    allowedTargets.add(ownModule.row.name);

    for (const target of ownModule.row.imports) {
      allowedTargets.add(target);
    }
  }

  for (const row of config.modules.values()) {
    if (!importedNames.has(row.name)) {
      continue;
    }

    for (const target of row.imports) {
      allowedTargets.add(target);
    }
  }

  return allowedTargets;
};

const permittedTargetsOf = (
  config: ProjectConfig,
  ownModule: LocatedModule | undefined,
  support: boolean,
): Set<string> | undefined => {
  if (support) {
    return allowedTargetsOf(config, ownModule);
  }

  if (ownModule === undefined) {
    return undefined;
  }

  return new Set(ownModule.row.imports);
};

const literalSourceOf = (source: ESTree.Expression): string | undefined => {
  if (source.type === 'Literal' && typeof source.value === 'string') {
    return source.value;
  }

  if (source.type !== 'TemplateLiteral' || source.expressions.length > 0) {
    return undefined;
  }

  return source.quasis[0]?.value.cooked ?? undefined;
};

export const moduleBoundariesRule: Rule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      notAllowed:
        'Module "{{source}}" must not import module "{{target}}". Add "{{target}}" to imports of [modules.{{source}}] in stomme.toml if the edge is intended.',
      private:
        'Import module "{{folder}}" through its entry file, not its private file "{{file}}". Add the file to public of [modules.{{folder}}] in stomme.toml if other modules depend on it.',
      unknownFile:
        'File "{{file}}" is not in a module. Add a [modules.<name>] row with its entry in stomme.toml.',
      computedImport:
        'Import a literal path so the module table can follow it. A computed import() hides its target.',
      roleDirection:
        'Role "{{source}}" must not import role "{{target}}". Move the code to a role that "{{source}}" may use.',
      brokenConfig: 'stomme.toml {{reason}}',
    },
  },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const sourceRoot = sourceRootOf(filename);

    if (sourceRoot === undefined) {
      return {};
    }

    const result = findConfig(posix.dirname(filename));

    if (result === undefined) {
      return {};
    }

    if (!result.ok) {
      return {
        Program(node) {
          context.report({ node, messageId: 'brokenConfig', data: { reason: result.reason } });
        },
      };
    }

    const { config } = result;

    if (config.modules.size === 0 && config.roles.size === 0) {
      return {};
    }

    const hasModules = config.modules.size > 0;
    const modules = locateModules(config);
    const roles = locateRoles(config);
    const ownPath = stripExtension(filename);
    const ownModule = moduleOf(modules, ownPath);
    const support = isSupportFile(sourceRoot, filename);
    const sourceName = ownModule?.row.name ?? ownPath.slice(sourceRoot.length + 1);
    const allowedTargets = permittedTargetsOf(config, ownModule, support);
    const ownRole = roleOf(roles, filename);

    const checkRole = (node: ESTree.Node, targetPath: string) => {
      const targetRole = roleOf(roles, targetPath);

      if (!support && breaksRoleDirection(ownRole, targetRole)) {
        context.report({
          node,
          messageId: 'roleDirection',
          data: { source: ownRole, target: targetRole },
        });
      }
    };

    const checkPrivateFile = (node: ESTree.Node, target: LocatedModule, targetPath: string) => {
      if (!target.isFolder || targetPath === target.location) {
        return;
      }

      if (isPublicPath(config, target, targetPath)) {
        return;
      }

      if (!containsPath(target, ownPath)) {
        context.report({
          node,
          messageId: 'private',
          data: {
            folder: target.row.name,
            file: targetPath.slice(target.location.length + 1),
          },
        });
      }
    };

    const checkTarget = (node: ESTree.Node, specifier: string) => {
      const targetPath = stripExtension(
        posix.normalize(posix.join(posix.dirname(filename), specifier)),
      );

      if (!targetPath.startsWith(`${sourceRoot}/`)) {
        return;
      }

      checkRole(node, targetPath);

      if (!hasModules) {
        return;
      }

      const target = moduleOf(modules, targetPath);

      if (!support && target !== undefined) {
        checkPrivateFile(node, target, targetPath);
      }

      if (allowedTargets === undefined || target === undefined || target === ownModule) {
        return;
      }

      if (!allowedTargets.has(target.row.name)) {
        context.report({
          node,
          messageId: 'notAllowed',
          data: { source: sourceName, target: target.row.name },
        });
      }
    };

    const check = (node: ESTree.Node, source: ESTree.Expression) => {
      const specifier = literalSourceOf(source);

      if (specifier === undefined || !specifier.startsWith('.')) {
        return;
      }

      checkTarget(node, specifier);
    };

    const checkSource = (node: ESTree.Node, source: ESTree.Expression | null | undefined) => {
      if (source !== null && source !== undefined) {
        check(node, source);
      }
    };

    return {
      Program(node) {
        if (hasModules && ownModule === undefined && !support) {
          context.report({
            node,
            messageId: 'unknownFile',
            data: { file: filename.slice(sourceRoot.length + 1) },
          });
        }
      },
      ImportDeclaration(node) {
        check(node, node.source);
      },
      ExportAllDeclaration(node) {
        check(node, node.source);
      },
      ExportNamedDeclaration(node) {
        checkSource(node, node.source);
      },
      ImportExpression(node) {
        const specifier = literalSourceOf(node.source);

        if (specifier === undefined) {
          if (!support) {
            context.report({ node, messageId: 'computedImport' });
          }

          return;
        }

        if (specifier.startsWith('.')) {
          checkTarget(node, specifier);
        }
      },
      TSImportType(node) {
        check(node, node.source);
      },
    };
  },
};
