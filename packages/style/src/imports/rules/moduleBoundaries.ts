import { existsSync } from 'node:fs';
import { posix } from 'node:path';

import type { ESTree, Rule } from '@oxlint/plugins';

import type { ModuleRow } from '../../moduleTable.ts';
import { constantString } from '../../syntax/constantString.ts';
import type { ProjectConfig } from '../config.ts';
import { findConfig } from '../config.ts';

interface LocatedModule {
  row: ModuleRow;
  location: string;
  // The folder, entry and public files of a closed module, without extensions.
  publicPaths: ReadonlySet<string>;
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

const isSupportFile = (
  projectRoot: string,
  sourceRoot: string | undefined,
  path: string,
): boolean => {
  if (/\.test\.tsx?$/.test(path)) {
    return true;
  }

  const root = sourceRoot ?? projectRoot;
  const directory = posix.dirname(path);
  const relativeDirectory = posix.relative(root, directory);
  const segments = relativeDirectory.split('/');

  return segments.some((segment, index) => {
    if (segment !== 'fixtures') {
      return false;
    }

    if (sourceRoot !== undefined) {
      return true;
    }

    const packageFile = posix.join(root, ...segments.slice(0, index + 1), 'package.json');

    return !existsSync(packageFile);
  });
};

const locateModule = (config: ProjectConfig, row: ModuleRow): LocatedModule => {
  const location = stripExtension(posix.join(config.root, row.path));

  if (row.kind !== 'closed') {
    return { row, location, publicPaths: new Set() };
  }

  const entry = posix.join(location, posix.basename(location));
  const publicFiles = row.public.map((file) => stripExtension(posix.join(config.root, file)));

  return { row, location, publicPaths: new Set([location, entry, ...publicFiles]) };
};

const locateModules = (config: ProjectConfig): LocatedModule[] =>
  [...config.modules.values()].map((row) => locateModule(config, row));

const sourceExtensions = ['cjs', 'cts', 'js', 'jsx', 'mjs', 'mts', 'ts', 'tsx'];

const hasSourceFile = (stem: string): boolean =>
  sourceExtensions.some((extension) => existsSync(`${stem}.${extension}`));

const matchesFile = (location: string, path: string): boolean => {
  const stripped = stripExtension(path);

  if (stripped === location) {
    return true;
  }

  if (!stripped.startsWith(location)) {
    return false;
  }

  const suffix = stripped.slice(location.length);

  if (!/^(?:\p{Lu}[^/]*)?\.test$/u.test(suffix)) {
    return false;
  }

  const ownerStem = stripped.slice(0, -'.test'.length);

  return ownerStem === location || !hasSourceFile(ownerStem);
};

// A folder row matches the path with its extension, so `src/jobs.ts` stays outside the row `src/jobs`.
const containsPath = (module: LocatedModule, path: string): boolean =>
  module.row.kind === 'file'
    ? matchesFile(module.location, path)
    : path === module.location || path.startsWith(`${module.location}/`);

const isPublicPath = (target: LocatedModule, targetPath: string): boolean => {
  if (target.row.kind === 'file') {
    return targetPath === target.location;
  }

  return target.row.kind !== 'closed' || target.publicPaths.has(targetPath);
};

const moduleOf = (modules: readonly LocatedModule[], path: string): LocatedModule | undefined =>
  modules
    .filter((module) => containsPath(module, path))
    .toSorted((first, second) => second.location.length - first.location.length)[0];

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

export const moduleBoundariesRule: Rule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      notAllowed:
        'Module "{{source}}" must not import module "{{target}}". Add "{{target}}" to imports of [modules.{{source}}] in stomme.toml if the edge is intended.',
      private:
        'Import module "{{folder}}" through its entry file, not its private file "{{file}}". Add the file to public of [modules.{{folder}}] in stomme.toml if other modules depend on it.',
      testFile:
        'Do not import "{{file}}", the test file of module "{{module}}". Import the module itself.',
      unknownFile:
        'File "{{file}}" is not in a module. Add a [modules.<name>] row whose path holds it in stomme.toml.',
      computedImport:
        'Import a literal path so the module table can follow it. A computed import() hides its target.',
      brokenConfig: 'stomme.toml {{reason}}',
    },
  },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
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

    if (config.modules.size === 0) {
      return {};
    }

    const modules = locateModules(config);
    const ownPath = stripExtension(filename);
    const ownModule = moduleOf(modules, filename);
    const sourceRoot = sourceRootOf(filename);

    if (sourceRoot === undefined && ownModule === undefined) {
      return {};
    }

    const relativeRoot = sourceRoot ?? config.root;
    const support = isSupportFile(config.root, sourceRoot, filename);
    const sourceName = ownModule?.row.name ?? ownPath.slice(relativeRoot.length + 1);
    const allowedTargets = permittedTargetsOf(config, ownModule, support);

    const checkPrivateFile = (node: ESTree.Node, target: LocatedModule, targetPath: string) => {
      if (isPublicPath(target, targetPath) || target === ownModule) {
        return;
      }

      if (target.row.kind === 'file') {
        context.report({
          node,
          messageId: 'testFile',
          data: { module: target.row.name, file: posix.basename(targetPath) },
        });

        return;
      }

      context.report({
        node,
        messageId: 'private',
        data: { folder: target.row.name, file: targetPath.slice(target.location.length + 1) },
      });
    };

    const checkTarget = (node: ESTree.Node, specifier: string) => {
      const resolvedPath = posix.normalize(posix.join(posix.dirname(filename), specifier));
      const targetPath = stripExtension(resolvedPath);
      const target = moduleOf(modules, resolvedPath);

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
      const specifier = constantString(source);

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
        if (ownModule === undefined && !support) {
          context.report({
            node,
            messageId: 'unknownFile',
            data: { file: filename.slice(relativeRoot.length + 1) },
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
        const specifier = constantString(node.source);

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
