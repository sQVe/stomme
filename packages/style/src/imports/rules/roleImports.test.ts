import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll } from 'vitest';

import { ruleTester } from '../../../tests/ruleTester.ts';
import { roleImportsRule } from './roleImports.ts';

const temporaryRoots: string[] = [];

const projectRoot = (files: Readonly<Record<string, string>>): string => {
  const root = mkdtempSync(join(tmpdir(), 'stomme-roles-'));

  temporaryRoots.push(root);

  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  return root;
};

afterAll(() => {
  for (const root of temporaryRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const sourceRoot = projectRoot({
  'package.json': '{ "name": "fixture", "private": true }\n',
  'stomme.toml':
    'schema = 1\n\n[roles]\ncli = "src/cli"\ncore = "src/core"\nkit = "src/kit"\nui = "src/ui"\n',
});

const tableRoot = projectRoot({
  'package.json': '{ "name": "fixture", "private": true }\n',
  'stomme.toml':
    'schema = 1\n\n[roles]\ncli = "src/cli"\ncore = "src/core"\n\n[modules.cli]\npath = "src/cli"\nimports = ["core"]\n\n[modules.core]\npath = "src/core"\nimports = ["cli"]\n',
});

const workspaceRoot = projectRoot({
  'package.json': '{ "name": "workspace", "private": true }\n',
  'packages/cli/package.json': '{ "name": "cli", "private": true }\n',
  'packages/core/package.json': '{ "name": "core", "private": true }\n',
  'stomme.toml': 'schema = 1\n\n[roles]\ncli = "packages/cli"\ncore = "packages/core"\n',
});

const outsideSourceRoot = projectRoot({
  'package.json': '{ "name": "fixture", "private": true }\n',
  'stomme.toml': 'schema = 1\n\n[roles]\ncli = "bin"\ncore = "lib"\n',
});

const appRoot = projectRoot({
  'package.json': '{ "name": "fixture", "private": true }\n',
  'stomme.toml':
    'schema = 1\n\n[roles]\napp = "src/app"\ncli = "src/cli"\ncore = "src/core"\nkit = "src/kit"\nui = "src/ui"\n',
});

const insideFixturesRoot = projectRoot({
  'fixtures/project/package.json': '{ "name": "fixture", "private": true }\n',
  'fixtures/project/stomme.toml': 'schema = 1\n\n[roles]\ncli = "src/cli"\ncore = "src/core"\n',
});

const badRolePathRoot = projectRoot({
  'package.json': '{ "name": "fixture", "private": true }\n',
  'stomme.toml': 'schema = 1\n\n[roles]\ncli = "src/cli"\ncore = "."\nui = "../ui"\n',
});

const noConfigRoot = projectRoot({ 'package.json': '{ "name": "fixture", "private": true }\n' });

ruleTester.run('role-imports', roleImportsRule, {
  valid: [
    {
      name: 'reports nothing without a stomme.toml',
      code: "import { main } from '../cli/main.js';\n\nexport const value = main;",
      filename: join(noConfigRoot, 'src/core/run.ts'),
    },
    {
      name: 'allows an import that the role directions allow',
      code: "import { run } from '../core/run.js';\n\nexport const value = run;",
      filename: join(sourceRoot, 'src/cli/main.ts'),
    },
    {
      name: 'allows ui to import kit',
      code: "import { button } from '../kit/button.js';\n\nexport const value = button;",
      filename: join(sourceRoot, 'src/ui/page.ts'),
    },
    {
      name: 'ignores a file outside every role',
      code: "import { main } from './cli/main.js';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/main.ts'),
    },
    {
      name: 'ignores an import within one role',
      code: "import { other } from './other.js';\n\nexport const value = other;",
      filename: join(sourceRoot, 'src/core/run.ts'),
    },
    {
      name: 'allows ui to import core',
      code: "import { run } from '../core/run.js';\n\nexport const value = run;",
      filename: join(sourceRoot, 'src/ui/page.ts'),
    },
    {
      name: 'ignores a file beside a role folder',
      code: "import { main } from '../cli.ts';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/core/run.ts'),
    },
    {
      name: 'ignores a test file',
      code: "import { main } from '../cli/main.js';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/core/run.test.ts'),
    },
    {
      name: 'allows app to import every role',
      code: "import { main } from '../cli/main.js';\nimport { run } from '../core/run.js';\nimport { button } from '../kit/button.js';\nimport { page } from '../ui/page.js';\n\nexport const value = [main, run, button, page];",
      filename: join(appRoot, 'src/app/app.ts'),
    },
    {
      name: 'ignores an import of a file outside every role',
      code: "import { main } from '../main.js';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/core/run.ts'),
    },
    {
      name: 'ignores a fixture file',
      code: "import { main } from '../../cli/main.js';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/core/fixtures/run.ts'),
    },
    {
      name: 'ignores a role path outside the project',
      code: "import { main } from '../cli/main.js';\n\nexport const value = main;",
      filename: join(badRolePathRoot, 'src/core/run.ts'),
    },
    {
      name: 'ignores an import by package name',
      code: "import { main } from 'cli';\n\nexport const value = main;",
      filename: join(workspaceRoot, 'packages/core/src/run.ts'),
    },
  ],
  invalid: [
    {
      name: 'reports an import that breaks a role direction, naming both roles',
      code: "import { main } from '../cli/main.js';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/core/run.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
    {
      name: 'reports kit importing the domain',
      code: "export type Run = import('../core/run.js').Run;",
      filename: join(sourceRoot, 'src/kit/button.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'kit', target: 'core' } }],
    },
    {
      name: 'reports a role direction that a row edge allows',
      code: "export { main } from '../cli/cli.js';",
      filename: join(tableRoot, 'src/core/core.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
    {
      name: 'reports a relative import between role packages',
      code: "import { main } from '../../cli/src/main.js';\n\nexport const value = main;",
      filename: join(workspaceRoot, 'packages/core/src/run.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
    {
      name: 'reports roles outside a source folder',
      code: "export const load = () => import('../bin/main.js');",
      filename: join(outsideSourceRoot, 'lib/run.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
    {
      name: 'reports a re-export of everything from a role it must not use',
      code: "export * from '../cli/main.js';",
      filename: join(sourceRoot, 'src/core/run.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
    {
      name: 'reports cli importing ui and kit',
      code: "import { page } from '../ui/page.js';\nimport { button } from '../kit/button.js';\n\nexport const value = [page, button];",
      filename: join(sourceRoot, 'src/cli/main.ts'),
      errors: [
        { messageId: 'roleDirection', data: { source: 'cli', target: 'ui' } },
        { messageId: 'roleDirection', data: { source: 'cli', target: 'kit' } },
      ],
    },
    {
      name: 'reports an import of a role folder itself',
      code: "import { main } from '../cli';\n\nexport const value = main;",
      filename: join(sourceRoot, 'src/core/run.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
    {
      name: 'reports a project that sits inside a fixtures folder',
      code: "import { main } from '../cli/main.js';\n\nexport const value = main;",
      filename: join(insideFixturesRoot, 'fixtures/project/src/core/run.ts'),
      errors: [{ messageId: 'roleDirection', data: { source: 'core', target: 'cli' } }],
    },
  ],
});
