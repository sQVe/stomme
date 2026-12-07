import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { it } from 'vitest';

import type { PackageTests } from '../packageHarness.ts';
import { linesWith } from '../packageHarness.ts';

const configHeader = 'schema = 1\n';

const projectFiles = (config: string, files: Record<string, string>) => ({
  'package.json': JSON.stringify({ name: 'case', private: true, type: 'module' }),
  'stomme.toml': `${configHeader}\n${config}`,
  ...files,
});

const diagnostics = (output: string) => linesWith(output, 'stomme-imports(module-boundaries)');

// The style config loads the imports plugin, so these tests lint through the consumer's style config.
export const importsLoadingTests: PackageTests = (context) => {
  it('installs a public package that ships the built imports plugin', async ({ expect }) => {
    const installed = join(context.consumer.directory, 'node_modules/@sqve/stomme-style');

    const manifest: unknown = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));

    expect(manifest).not.toHaveProperty('private');
    await expect(readFile(join(installed, 'dist/imports/plugin.js'), 'utf8')).resolves.not.toBe('');

    await expect(readFile(join(installed, 'dist/imports/plugin.d.ts'), 'utf8')).resolves.not.toBe(
      '',
    );
  });

  it('loads the imports plugin through the style config and reports a refused import', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      projectFiles(
        `[modules.alpha]
path = "src/alpha.ts"

[modules.beta]
path = "src/beta.ts"
`,
        {
          'src/alpha.ts': "import { beta } from './beta.js';\n\nexport const value = beta;\n",
          'src/beta.ts': 'export const beta = 1;\n',
        },
      ),
      onTestFinished,
    );

    const result = await context.consumer.ordinaryLint([folder]);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(diagnostics(result.stdout)).toHaveLength(1);
    expect(diagnostics(result.stdout)[0]).toContain('must not import module "beta"');
  });
};

export const importsBehaviorTests: PackageTests = (context) => {
  it('fails new shared files and shared imports that the module table does not list', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      projectFiles(
        `[modules.errors]
path = "src/errors.ts"

[modules.schema]
path = "src/schema.ts"

[modules.skillTools]
path = "src/skillTools.ts"

[modules.github]
path = "src/github.ts"
`,
        {
          'src/example.ts': 'export const value = 1;\n',
          'src/skillTools.ts':
            "import { runGithub } from './github.js';\n\nexport const value = runGithub;\n",
          'src/errors.ts':
            "import type { Problem } from './schema.js';\n\nexport type Value = Problem;\n",
        },
      ),
      onTestFinished,
    );

    const result = await context.consumer.ordinaryLint([folder]);
    const found = diagnostics(result.stdout);
    const linesFor = (file: string) => found.filter((line) => line.includes(file));
    const refusedFiles = ['example.ts', 'skillTools.ts', 'errors.ts'];

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(found).toHaveLength(refusedFiles.length);
    expect(linesFor('example.ts')[0]).toContain('File "example.ts" is not in a module');
    expect(linesFor('skillTools.ts')[0]).toContain('"skillTools" must not import module "github"');
    expect(linesFor('errors.ts')[0]).toContain('"errors" must not import module "schema"');
  });

  it('keeps extensions out of shared modules but lets the package entry load them', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      projectFiles(
        `[modules.skillTools]
path = "src/skillTools.ts"

[modules."extensions/commit"]
path = "src/extensions/commit"

[modules.tau]
path = "src/tau.ts"
imports = ["extensions/commit"]
`,
        {
          'src/skillTools.ts':
            "import commit from './extensions/commit/commit.js';\n\nexport default commit;\n",
          'src/tau.ts':
            "import commit from './extensions/commit/commit.js';\n\nexport default commit;\n",
        },
      ),
      onTestFinished,
    );

    const result = await context.consumer.ordinaryLint([folder]);
    const found = diagnostics(result.stdout);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('skillTools.ts');
  });

  it('keeps private controller files out of the rest of the subagents extension', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      projectFiles(
        `[modules."extensions/subagents"]
path = "src/extensions/subagents"
imports = ["extensions/subagents/controller"]

[modules."extensions/subagents/controller"]
path = "src/extensions/subagents/controller"
public = ["src/extensions/subagents/controller/budget.ts", "src/extensions/subagents/controller/controller.ts", "src/extensions/subagents/controller/record.ts"]
`,
        {
          'src/extensions/subagents/probe.ts': [
            "import { launchTiming } from './controller/budget.js';",
            "import { WorkerController } from './controller/controller.js';",
            "import { EvidenceUnavailableError } from './controller/record.js';",
            "import { stopOwnedWorker } from './controller/stop.js';",
            '',
            'export const value = [launchTiming, WorkerController, EvidenceUnavailableError, stopOwnedWorker];',
            '',
          ].join('\n'),
        },
      ),
      onTestFinished,
    );

    const result = await context.consumer.ordinaryLint([folder]);
    const found = diagnostics(result.stdout);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('probe.ts:4:1');
    expect(found[0]).toContain('private file "stop"');
  });

  it('ignores an unrelated src folder above the project root', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      {
        'src/project/package.json': '{}\n',
        'src/project/stomme.toml': `${configHeader}\n[modules.app]\npath = "src/app.ts"\n`,
        'src/project/src/app.ts': 'export const app = 1;\n',
        'src/project/scripts/probe.ts': 'export const value = 1;\n',
        'src/project/lint/probe.ts': 'export const value = 1;\n',
        'src/project/tests/probe.ts': 'export const value = 1;\n',
      },
      onTestFinished,
    );

    const result = await context.consumer.ordinaryLint([folder]);

    expect(result.error).toBeUndefined();
    expect(diagnostics(result.stdout)).toEqual([]);
  });
};
