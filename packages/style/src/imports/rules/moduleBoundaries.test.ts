import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll } from 'vitest';

import { tauModuleConfig } from '../../../tests/imports/tauModuleConfig.ts';
import { ruleTester } from '../../../tests/ruleTester.ts';
import { moduleBoundariesRule } from './moduleBoundaries.ts';

const temporaryRoots: string[] = [];

const projectRoot = (config: string | undefined): string => {
  const root = mkdtempSync(join(tmpdir(), 'stomme-imports-'));

  temporaryRoots.push(root);
  writeFileSync(join(root, 'package.json'), '{ "name": "fixture", "private": true }\n');

  if (config !== undefined) {
    writeFileSync(join(root, 'stomme.toml'), config);
  }

  return root;
};

const configHeader = 'schema = 1\n';

afterAll(() => {
  for (const root of temporaryRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const crossingRoot = projectRoot(
  `${configHeader}
[modules.alpha]
path = "src/alpha.ts"

[modules.beta]
path = "src/beta.ts"
imports = ["alpha"]
`,
);

const workspaceRoot = projectRoot(
  `${configHeader}
[modules.a]
path = "lib/a"
open = true

[modules.b]
path = "lib/b"
open = true

[modules.x]
path = "packages/x/src"
open = true

[modules.y]
path = "packages/y/src"
open = true

[modules.helpers]
path = "packages/fixtures/lib/helpers"
imports = ["store"]

[modules.store]
path = "packages/fixtures/lib/store"
`,
);

for (const name of ['x', 'y', 'fixtures']) {
  const packageRoot = join(workspaceRoot, 'packages', name);

  mkdirSync(packageRoot, { recursive: true });
  writeFileSync(join(packageRoot, 'package.json'), '{}\n');
}

const fixturePackageRoot = join(workspaceRoot, 'packages/fixtures/lib/helpers/fixtures/app');

mkdirSync(fixturePackageRoot, { recursive: true });
writeFileSync(join(fixturePackageRoot, 'package.json'), '{}\n');

const nestedProjectRoot = join(workspaceRoot, 'fixtures/project');

mkdirSync(nestedProjectRoot, { recursive: true });

writeFileSync(
  join(nestedProjectRoot, 'stomme.toml'),
  `${configHeader}
[modules.helpers]
path = "lib/helpers"
imports = ["store"]

[modules.store]
path = "lib/store"
`,
);

const singleFileRoot = projectRoot(
  `${configHeader}
[modules."check/config"]
path = "src/core/check/config"
imports = ["check/shared"]

[modules."check/copy"]
path = "src/core/check/copy.ts"
imports = ["check/config", "check/git", "check/snapshot"]

[modules."check/git"]
path = "src/core/check/git.ts"

[modules."check/gitRemote"]
path = "src/core/check/gitRemote.ts"

[modules."check/shared"]
path = "src/core/check/shared.ts"

[modules."check/snapshot"]
path = "src/core/check/snapshot.ts"

[modules.main]
path = "src/main.ts"
`,
);

const singleFileEdgeRoot = projectRoot(
  `${configHeader}
[modules.button]
path = "src/button.tsx"

[modules.git]
path = "src/git.ts"

[modules.main]
path = "src/main.ts"
imports = ["git"]
`,
);

const nestedFileRoot = projectRoot(
  `${configHeader}
[modules.check]
path = "src/core/check"

[modules."check/git"]
path = "src/core/check/git.ts"
`,
);

mkdirSync(join(nestedFileRoot, 'src/core/check'), { recursive: true });
writeFileSync(join(nestedFileRoot, 'src/core/check/gitHelpers.ts'), 'export const helper = 1;\n');

const folderRoot = projectRoot(
  `${configHeader}
[modules.config]
path = "src/config"
public = ["src/config/models.ts"]

[modules.consumer]
path = "src/consumer.ts"
imports = ["config"]
`,
);

const commonJsRoot = projectRoot(
  `${configHeader}
[modules.alpha]
path = "src/alpha/index.cts"

[modules.beta]
path = "src/beta/index.cts"
`,
);

const openRoot = projectRoot(
  `${configHeader}
[modules.core]
path = "src/core"
open = true

[modules.consumer]
path = "src/consumer.ts"
imports = ["core"]
`,
);

const nestedRoot = projectRoot(
  `${configHeader}
[modules.jobs]
path = "src/jobs"

[modules.worker]
path = "src/jobs/worker"
imports = ["jobs"]
`,
);

const roleRoot = projectRoot(
  `${configHeader}
[roles]
cli = "src/cli"
core = "src/core"
kit = "src/kit"
ui = "src/ui"
`,
);

const tauRoot = projectRoot(tauModuleConfig);
const noConfigRoot = projectRoot(undefined);
const brokenRoot = projectRoot('schema = 2\n');

const tauFile = (path: string) => join(tauRoot, path);

ruleTester.run('module-boundaries', moduleBoundariesRule, {
  valid: [
    {
      name: 'lets a fixture outside src import a private file',
      code: "import { value } from '../../store/internal.ts';\n\nexport const fake = value;",
      filename: join(workspaceRoot, 'packages/fixtures/lib/helpers/fixtures/fake.ts'),
    },
    {
      name: 'lets a fixture containing a package outside src import a private file',
      code: "import { value } from '../../../../store/internal.ts';\n\nexport const fake = value;",
      filename: join(fixturePackageRoot, 'lib/fake.ts'),
    },
    {
      name: 'reports nothing without a stomme.toml',
      code: 'export const value = 1;',
      filename: join(noConfigRoot, 'src/example.ts'),
    },
    {
      name: 'allows any file of an open module',
      code: "import { lesson } from './core/lesson/lesson.js';\n\nexport const value = lesson;",
      filename: join(openRoot, 'src/consumer.ts'),
    },
    {
      name: 'places a nested file in the folder row above it',
      code: "import { other } from '../other.js';\n\nexport const value = other;",
      filename: join(openRoot, 'src/core/lesson/lesson.ts'),
    },
    {
      name: 'reports no unlisted file in a project with roles and no rows',
      code: "import { run } from './core/run.js';\n\nexport const value = run;",
      filename: join(roleRoot, 'src/main.ts'),
    },
    {
      name: 'allows an import that the table lists',
      code: "import { alpha } from './alpha';\n\nexport const value = alpha;",
      filename: join(crossingRoot, 'src/beta.ts'),
    },
    {
      name: 'allows a sibling test to import its single-file owner',
      code: "import { git } from './git.ts';\n\nexport const value = git;",
      filename: join(singleFileRoot, 'src/core/check/git.test.ts'),
    },
    {
      name: 'allows a sibling test to use the imports of its single-file owner',
      code: "import { git } from './git.ts';\nimport { snapshot } from './snapshot.ts';\n\nexport const value = [git, snapshot];",
      filename: join(singleFileRoot, 'src/core/check/copy.test.ts'),
    },
    {
      name: 'allows a test with a behavior suffix to import its single-file owner',
      code: "import { git } from './git.ts';\n\nexport const value = git;",
      filename: join(singleFileRoot, 'src/core/check/gitFetch.test.ts'),
    },
    {
      name: 'allows a sibling test to import a shared target like any test',
      code: "import { shared } from './shared.ts';\n\nexport const value = shared;",
      filename: join(singleFileRoot, 'src/core/check/copy.test.ts'),
    },
    {
      name: 'allows a sibling test to import a private file like any test',
      code: "import { hidden } from './config/hidden.ts';\n\nexport const value = hidden;",
      filename: join(singleFileRoot, 'src/core/check/copy.test.ts'),
    },
    {
      name: 'allows a behavior suffix that starts with a non-ASCII uppercase letter',
      code: "import { git } from './git.ts';\n\nexport const value = git;",
      filename: join(singleFileRoot, 'src/core/check/gitÖverföring.test.ts'),
    },
    {
      name: 'allows a TSX test to import its single-file owner',
      code: "import { button } from './button.tsx';\n\nexport const value = button;",
      filename: join(singleFileEdgeRoot, 'src/button.test.tsx'),
    },
    {
      name: 'leaves a test with its own owner file to that file',
      code: "import { helper } from './gitHelpers.ts';\n\nexport const value = helper;",
      filename: join(nestedFileRoot, 'src/core/check/gitHelpers.test.ts'),
    },
    {
      name: 'ignores a target in no module',
      code: "import { value } from './unlisted.js';\n\nexport const result = value;",
      filename: join(crossingRoot, 'src/alpha.ts'),
    },
    {
      name: 'ignores a target above src that no module owns',
      code: "import { value } from '../outside.js';\n\nexport const result = value;",
      filename: join(crossingRoot, 'src/alpha.ts'),
    },
    {
      name: 'ignores a file outside the source root without a config',
      code: 'export const value = 1;',
      filename: join(noConfigRoot, 'tests/probe.ts'),
    },
    {
      name: 'allows a public file of an owner folder',
      code: "import { models } from './config/models.js';\n\nexport const value = models;",
      filename: join(folderRoot, 'src/consumer.ts'),
    },
    {
      name: 'allows an extensionless folder import',
      code: "import { config } from './config';\n\nexport const value = config;",
      filename: join(folderRoot, 'src/consumer.ts'),
    },
    {
      name: 'allows the entry file of an owner folder',
      code: "import { config } from './config/config.js';\n\nexport const value = config;",
      filename: join(folderRoot, 'src/consumer.ts'),
    },
    {
      code: "import { own } from './own.js';\n\nexport const value = own;",
      filename: tauFile('src/extensions/probe/probe.ts'),
    },
    {
      code: "import { errorMessage } from '../../errors.js';\n\nexport const value = errorMessage;",
      filename: tauFile('src/extensions/probe/probe.ts'),
    },
    {
      code: "import { parseModelEntry } from '../../config/models.js';\n\nexport const value = parseModelEntry;",
      filename: tauFile('src/extensions/probe/probe.ts'),
    },
    {
      code: "import { errorMessage } from '../errors.js';\n\nexport const value = errorMessage;",
      filename: tauFile('src/extensions/flat.ts'),
    },
    {
      code: "import commit from './extensions/commit/commit.js';\nimport coding from './extensions/coding.js';\n\nexport default [commit, coding];",
      filename: tauFile('src/tau.ts'),
    },
    {
      code: "import { readOwnedWorker } from './extensions/subagents/controller/record.js';\n\nexport const value = readOwnedWorker;",
      filename: tauFile('src/tau.ts'),
    },
    {
      code: "import { readOwnedWorker } from './controller/record.js';\nimport { names } from './names.js';\n\nexport const value = [readOwnedWorker, names];",
      filename: tauFile('src/extensions/subagents/subagents.ts'),
    },
    {
      code: "import { effectiveAllowedModels } from '../../config/allowedModels.js';\n\nexport const value = effectiveAllowedModels;",
      filename: tauFile('src/extensions/probe/probe.test.ts'),
    },
    {
      code: "import { effectiveAllowedModels } from '../../../config/allowedModels.js';\n\nexport const value = effectiveAllowedModels;",
      filename: tauFile('src/extensions/probe/fixtures/fake.ts'),
    },
    {
      code: "import { helper } from '../src/extensions/probe/helper.js';\n\nexport const value = helper;",
      filename: tauFile('tests/probe.ts'),
    },
    {
      code: "import { describeSchemaProblem } from './schema.js';\n\nexport const value = describeSchemaProblem;",
      filename: tauFile('src/command.ts'),
    },
    {
      code: "import { withFileLock } from '../fileLock/fileLock.js';\n\nexport const value = withFileLock;",
      filename: tauFile('src/inbox/endpoint.ts'),
    },
    {
      code: "import { startInbox } from '../../inbox/inbox.js';\n\nexport const value = startInbox;",
      filename: tauFile('src/extensions/inbox/lifecycle.ts'),
    },
    {
      code: "import { parseModelEntry } from './models.js';\nimport { readConfig } from './config.js';\n\nexport const value = [parseModelEntry, readConfig];",
      filename: tauFile('src/config/allowedModels.ts'),
    },
    {
      code: "import type { Problem } from './schema.js';\n\nexport type Value = Problem;",
      filename: tauFile('src/command.ts'),
    },
    {
      code: "import { keys } from '../skillTools.js';\nexport const value = keys;",
      filename: tauFile('src/reviewCapture/fixtures/fakeGit.ts'),
    },
    {
      code: "import { anything } from './github.js';\n\nexport const value = anything;",
      filename: tauFile('src/skillTools.test.ts'),
    },
    {
      code: 'export const load = (name: string) => import(name);',
      filename: tauFile('src/skillTools.test.ts'),
    },
    {
      name: 'allows a flat support file outside any module to import a shared module',
      code: "import { schema } from './schema.js';\n\nexport const value = schema;",
      filename: tauFile('src/alpha.test.ts'),
    },
    {
      code: 'export const value = 1;',
      filename: tauFile('src/skills/tdd/helper.ts'),
    },
    {
      code: 'export const value = 1;',
      filename: tauFile('src/extensions/snippets/snippets.ts'),
    },
    {
      code: 'export const load = (name: string) => import(name);',
      filename: tauFile('tests/probe.ts'),
    },
    {
      code: "import { stopOwnedWorker } from './stop.js';\n\nexport const value = stopOwnedWorker;",
      filename: tauFile('src/extensions/subagents/controller/controller.ts'),
    },
    {
      code: "import { readOwnedWorker } from './controller/record.js';\n\nexport const value = readOwnedWorker;",
      filename: tauFile('src/extensions/subagents/subagents.ts'),
    },
    {
      code: "import { lookupRunner } from './runner/runners.js';\n\nexport const value = lookupRunner;",
      filename: tauFile('src/extensions/tdd/observation.ts'),
    },
    {
      code: "import { snippet } from './asset.js';\n\nexport const value = snippet;",
      filename: tauFile('src/extensions/snippets/snippets/loader.ts'),
    },
    {
      code: "import { keys } from '../../../skillTools.js';\n\nexport const value = keys;",
      filename: tauFile('src/extensions/snippets/fixtures/helper.ts'),
    },
  ],
  invalid: [
    {
      name: 'uses the longest matching stem as the single-file owner',
      code: "import { git } from './git.ts';\n\nexport const value = git;",
      filename: join(singleFileRoot, 'src/core/check/gitRemoteFetch.test.ts'),
      errors: [
        { messageId: 'notAllowed', data: { source: 'check/gitRemote', target: 'check/git' } },
      ],
    },
    {
      name: 'keeps a test with a lowercase suffix outside the single-file module',
      code: "import { git } from './git.ts';\n\nexport const value = git;",
      filename: join(singleFileRoot, 'src/core/check/gitx.test.ts'),
      errors: [
        { messageId: 'notAllowed', data: { source: 'core/check/gitx.test', target: 'check/git' } },
      ],
    },
    {
      name: 'keeps a test in a subfolder outside the single-file module',
      code: "import { git } from '../git.ts';\n\nexport const value = git;",
      filename: join(singleFileRoot, 'src/core/check/gitRemote/fetch.test.ts'),
      errors: [
        {
          messageId: 'notAllowed',
          data: { source: 'core/check/gitRemote/fetch.test', target: 'check/git' },
        },
      ],
    },
    {
      name: 'checks a sibling test imported with a JavaScript extension',
      code: "import { value } from './core/check/git.test.js';\n\nexport default value;",
      filename: join(singleFileRoot, 'src/main.ts'),
      errors: [
        { messageId: 'testFile', data: { module: 'check/git', file: 'git.test' } },
        { messageId: 'notAllowed', data: { source: 'main', target: 'check/git' } },
      ],
    },
    {
      name: 'checks a sibling test imported without an extension',
      code: "import { value } from './core/check/git.test';\n\nexport default value;",
      filename: join(singleFileRoot, 'src/main.ts'),
      errors: [
        { messageId: 'testFile', data: { module: 'check/git', file: 'git.test' } },
        { messageId: 'notAllowed', data: { source: 'main', target: 'check/git' } },
      ],
    },
    {
      name: 'refuses a sibling test through an edge to its single-file module',
      code: "import { value } from './git.test.ts';\n\nexport default value;",
      filename: join(singleFileEdgeRoot, 'src/main.ts'),
      errors: [{ messageId: 'testFile', data: { module: 'git', file: 'git.test' } }],
    },
    {
      name: 'checks an imported sibling test against its single-file module',
      code: "import { value } from './core/check/git.test.ts';\n\nexport default value;",
      filename: join(singleFileRoot, 'src/main.ts'),
      errors: [
        { messageId: 'testFile', data: { module: 'check/git', file: 'git.test' } },
        { messageId: 'notAllowed', data: { source: 'main', target: 'check/git' } },
      ],
    },
    {
      code: "import { names } from '../names.js';\n\nexport const value = names;",
      filename: tauFile('src/extensions/subagents/controller/controller.ts'),
      errors: [{ messageId: 'private', data: { folder: 'extensions/subagents', file: 'names' } }],
    },
    {
      name: 'reports a nested module importing a private file of the module around it',
      code: "import { queue } from '../internal.js';\n\nexport const value = queue;",
      filename: join(nestedRoot, 'src/jobs/worker/worker.ts'),
      errors: [{ messageId: 'private', data: { folder: 'jobs', file: 'internal' } }],
    },
    {
      name: 'reports an import that crosses the table, naming the edge',
      code: "import { beta } from './beta.js';\n\nexport const value = beta;",
      filename: join(crossingRoot, 'src/alpha.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'alpha', target: 'beta' } }],
    },
    {
      name: 'reports a forbidden import between modules outside src',
      code: "import { b } from '../b/b.ts';\n\nexport const a = b;",
      filename: join(workspaceRoot, 'lib/a/a.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'a', target: 'b' } }],
    },
    {
      name: 'reports a forbidden relative import between workspace packages',
      code: "import { y } from '../../y/src/y.ts';\n\nexport const x = y;",
      filename: join(workspaceRoot, 'packages/x/src/x.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'x', target: 'y' } }],
    },
    {
      name: 'checks production imports outside src in a package named fixtures',
      code: "import { value } from '../store/internal.ts';\n\nexport const helper = value;",
      filename: join(workspaceRoot, 'packages/fixtures/lib/helpers/helpers.ts'),
      errors: [{ messageId: 'private', data: { folder: 'store', file: 'internal' } }],
    },
    {
      name: 'ignores fixture folders above the project config when classifying support files',
      code: "import { value } from '../store/internal.ts';\n\nexport const helper = value;",
      filename: join(nestedProjectRoot, 'lib/helpers/helpers.ts'),
      errors: [{ messageId: 'private', data: { folder: 'store', file: 'internal' } }],
    },
    {
      name: 'reports a type import that crosses the table, naming the edge',
      code: "import type { Beta } from './beta.js';\n\nexport type Value = Beta;",
      filename: join(crossingRoot, 'src/alpha.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'alpha', target: 'beta' } }],
    },
    {
      name: 'reports a forbidden import through a CommonJS specifier',
      code: "import { beta } from '../beta/index.cjs';\n\nexport const value = beta;",
      filename: join(commonJsRoot, 'src/alpha/index.cts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'alpha', target: 'beta' } }],
    },
    {
      name: 'reports a type import expression that crosses the table',
      code: "export type Value = import('./beta.js').Beta;",
      filename: join(crossingRoot, 'src/alpha.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'alpha', target: 'beta' } }],
    },
    {
      name: 'reports a template literal import that crosses the table',
      code: 'export const load = () => import(`./beta.js`);',
      filename: join(crossingRoot, 'src/alpha.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'alpha', target: 'beta' } }],
    },
    {
      name: 'reports a flat support file outside any module that imports the root',
      code: "import tau from './tau.js';\n\nexport default tau;",
      filename: tauFile('src/alpha.test.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'alpha.test', target: 'tau' } }],
    },
    {
      name: 'reports a reach into an owner folder past its entry file',
      code: "import { allowed } from './config/allowed.js';\n\nexport const value = allowed;",
      filename: join(folderRoot, 'src/consumer.ts'),
      errors: [{ messageId: 'private', data: { folder: 'config', file: 'allowed' } }],
    },
    {
      name: 'reports a refused stomme.toml for a file outside src',
      code: 'export const value = 1;',
      filename: join(brokenRoot, 'lib/example.ts'),
      errors: [
        {
          messageId: 'brokenConfig',
          data: {
            reason: 'has `schema = 2`; this package reads `schema = 1`',
          },
        },
      ],
    },
    {
      name: 'reports a file beside a folder row as outside every module',
      code: 'export const value = 1;',
      filename: join(folderRoot, 'src/config.ts'),
      errors: [{ messageId: 'unknownFile', data: { file: 'config.ts' } }],
    },
    {
      name: 'reports a refused stomme.toml once',
      code: 'export const value = 1;',
      filename: join(brokenRoot, 'src/example.ts'),
      errors: [
        {
          messageId: 'brokenConfig',
          data: {
            reason: 'has `schema = 2`; this package reads `schema = 1`',
          },
        },
      ],
    },
    {
      code: "import coding from '../coding.js';\n\nexport default coding;",
      filename: tauFile('src/extensions/probe/probe.test.ts'),
      errors: [
        {
          messageId: 'notAllowed',
          data: { source: 'extensions/probe', target: 'extensions/coding' },
        },
      ],
    },
    {
      code: "import coding from '../../coding.js';\n\nexport default coding;",
      filename: tauFile('src/extensions/probe/fixtures/fake.ts'),
      errors: [
        {
          messageId: 'notAllowed',
          data: { source: 'extensions/probe', target: 'extensions/coding' },
        },
      ],
    },
    {
      code: "import tau from '../../tau.js';\n\nexport default tau;",
      filename: tauFile('src/extensions/probe/probe.test.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'extensions/probe', target: 'tau' } }],
    },
    {
      code: "import { stopOwnedWorker } from './controller/stop.js';\n\nexport const value = stopOwnedWorker;",
      filename: tauFile('src/extensions/subagents/subagents.ts'),
      errors: [
        {
          messageId: 'private',
          data: { folder: 'extensions/subagents/controller', file: 'stop' },
        },
      ],
    },
    {
      code: "import { defaultSpawn } from './runner/process.js';\n\nexport const value = defaultSpawn;",
      filename: tauFile('src/extensions/tdd/observation.ts'),
      errors: [
        { messageId: 'private', data: { folder: 'extensions/tdd/runner', file: 'process' } },
      ],
    },
    {
      code: "import coding from '../coding.js';\n\nexport default coding;",
      filename: tauFile('src/extensions/snippets/snippets.ts'),
      errors: [
        {
          messageId: 'notAllowed',
          data: { source: 'extensions/snippets', target: 'extensions/coding' },
        },
      ],
    },
    {
      code: "import { commitToolGuidelines } from '../commit/tool.js';\n\nexport const value = commitToolGuidelines;",
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [
        { messageId: 'private', data: { folder: 'extensions/commit', file: 'tool' } },
        {
          messageId: 'notAllowed',
          data: { source: 'extensions/probe', target: 'extensions/commit' },
        },
      ],
    },
    {
      code: "export { commitToolGuidelines } from '../commit/tool.js';",
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [{ messageId: 'private' }, { messageId: 'notAllowed' }],
    },
    {
      code: "export const load = () => import('../commit/tool.js');",
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [{ messageId: 'private' }, { messageId: 'notAllowed' }],
    },
    {
      code: "import coding from '../coding.js';\n\nexport default coding;",
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [
        {
          messageId: 'notAllowed',
          data: { source: 'extensions/probe', target: 'extensions/coding' },
        },
      ],
    },
    {
      code: "import commit from './commit/commit.js';\n\nexport default commit;",
      filename: tauFile('src/extensions/flat.ts'),
      errors: [
        {
          messageId: 'notAllowed',
          data: { source: 'extensions/flat', target: 'extensions/commit' },
        },
      ],
    },
    {
      code: "import tau from '../../tau.js';\n\nexport default tau;",
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'extensions/probe', target: 'tau' } }],
    },
    {
      code: "import tau from '../tau.js';\n\nexport default tau;",
      filename: tauFile('src/extensions/flat.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'extensions/flat', target: 'tau' } }],
    },
    {
      code: "import tau from './tau.js';\n\nexport default tau;",
      filename: tauFile('src/skillTools.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'skillTools', target: 'tau' } }],
    },
    {
      code: "import tau from '../tau.js';\n\nexport default tau;",
      filename: tauFile('src/config/models.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'config', target: 'tau' } }],
    },
    {
      code: "import { effectiveAllowedModels } from '../../config/allowedModels.js';\n\nexport const value = effectiveAllowedModels;",
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [{ messageId: 'private', data: { folder: 'config', file: 'allowedModels' } }],
    },
    {
      code: "import { effectiveAllowedModels } from './config/allowedModels.js';\n\nexport const value = effectiveAllowedModels;",
      filename: tauFile('src/tau.ts'),
      errors: [{ messageId: 'private', data: { folder: 'config', file: 'allowedModels' } }],
    },
    {
      code: 'export const value = 1;',
      filename: tauFile('src/example.ts'),
      errors: [{ messageId: 'unknownFile', data: { file: 'example.ts' } }],
    },
    {
      code: 'export const value = 1;',
      filename: tauFile('src/unlisted/helper.ts'),
      errors: [{ messageId: 'unknownFile', data: { file: 'unlisted/helper.ts' } }],
    },
    {
      code: "import { keys } from './skillTools.js';\n\nexport const value = keys;",
      filename: tauFile('src/command.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'command', target: 'skillTools' } }],
    },
    {
      code: "import type { Keys } from './skillTools.js';\n\nexport type Value = Keys;",
      filename: tauFile('src/command.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'command', target: 'skillTools' } }],
    },
    {
      code: "export { keys } from './skillTools.js';",
      filename: tauFile('src/command.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'command', target: 'skillTools' } }],
    },
    {
      code: "export const load = () => import('./skillTools.js');",
      filename: tauFile('src/command.ts'),
      errors: [{ messageId: 'notAllowed' }],
    },
    {
      code: "import { getAgentDirectory } from '../tauDirectory.js';\n\nexport const value = getAgentDirectory;",
      filename: tauFile('src/inbox/endpoint.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'inbox', target: 'tauDirectory' } }],
    },
    {
      code: "import { openEndpoint } from '../../inbox/endpoint.js';\n\nexport const value = openEndpoint;",
      filename: tauFile('src/extensions/inbox/lifecycle.ts'),
      errors: [{ messageId: 'private', data: { folder: 'inbox', file: 'endpoint' } }],
    },
    {
      code: "import { keys } from '../skillTools.js';\n\nexport const value = keys;",
      filename: tauFile('src/config/models.ts'),
      errors: [{ messageId: 'notAllowed', data: { source: 'config', target: 'skillTools' } }],
    },
    {
      code: "import { commitToolGuidelines } from './extensions/commit/commit.js';\n\nexport const value = commitToolGuidelines;",
      filename: tauFile('src/skillTools.ts'),
      errors: [
        { messageId: 'notAllowed', data: { source: 'skillTools', target: 'extensions/commit' } },
      ],
    },
    {
      code: 'export const load = (name: string) => import(name);',
      filename: tauFile('src/skillTools.ts'),
      errors: [{ messageId: 'computedImport' }],
    },
    {
      code: 'export const load = (name: string) => import(name);',
      filename: tauFile('src/extensions/probe/probe.ts'),
      errors: [{ messageId: 'computedImport' }],
    },
  ],
});
