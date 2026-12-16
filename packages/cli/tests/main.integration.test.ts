import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { completeProject } from './completeProject.ts';
import { readText, writeText } from './fileTree.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runNode } from './runNode.ts';
import { spawnedTestTimeout } from './spawnedTestTimeout.ts';
import { writeProject } from './writeProject.ts';

const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const styleModulePath = join(repositoryRoot, 'packages/style/src/style.ts');
const styleModuleUrl = pathToFileURL(styleModulePath).href;
const cliModules = join(repositoryRoot, 'packages/cli/node_modules');
const vitePlusBin = join(cliModules, 'vite-plus/dist/bin.js');
const effectTypeCheckBin = join(cliModules, '@effect/tsgo/dist/effect-tsgo.cjs');

// One line for each diagnostic the starter turns on, first outside and then inside an Effect.
const coveredGlobals = {
  globalConsole: "export const a = () => { console.log('text'); };",
  globalDate: 'export const b = () => Date.now();',
  globalFetch: "export const c = () => fetch('https://example.com');",
  globalRandom: 'export const d = () => Math.random();',
  globalTimers: 'export const e = () => setTimeout(() => undefined, 1);',
  processEnv: "export const f = () => process.env['HOME'];",
  preferSchemaTaggedError: "export class Failure extends Data.TaggedError('Failure')<{}> {}",
  globalConsoleInEffect: "export const g = Effect.gen(function* () { console.log('text'); });",
  globalDateInEffect: 'export const h = Effect.gen(function* () { return Date.now(); });',
  globalFetchInEffect:
    "export const i = Effect.gen(function* () { return fetch('https://example.com'); });",
  globalRandomInEffect: 'export const j = Effect.gen(function* () { return Math.random(); });',
  globalTimersInEffect:
    'export const k = Effect.gen(function* () { setTimeout(() => undefined, 1); });',
  processEnvInEffect: "export const l = Effect.gen(function* () { return process.env['HOME']; });",
};

const noteEditorPath = 'src/NoteEditor.ts';

const noteEditorSource = [
  "import { Schema } from 'effect';",
  "import { UiSchema } from 'effect/ui';",
  "import { Html } from 'effect/ui/html';",
  '',
  'const NoteEditorMessage = UiSchema.TaggedEnum({',
  '  ClickedDiscard: {},',
  '});',
  '',
  'const Model = Schema.Struct({',
  '  title: Schema.String,',
  '});',
  '',
  'export const NoteEditor = Html.component({',
  "  name: 'NoteEditor',",
  '  props: Schema.Struct({}),',
  '  model: Model,',
  '  message: NoteEditorMessage,',
  '}).make({',
  "  init: () => ({ title: '' }),",
  '  update: {',
  "    ClickedDiscard: (state) => state.evolve({ title: '' }),",
  '  },',
  '  view: (h, model) =>',
  '    h.section.children(',
  '      h.p.children(model.title),',
  "      h.button.on('click', NoteEditorMessage.ClickedDiscard()).children('Discard'),",
  '    ),',
  '});',
  '',
].join('\n');

// Wires workspace packages into a generated project so Vite Plus loads its real `vite.config.ts`
// without running `pnpm install` or needing `packages/style/dist` to exist first.
const wireWorkspaceStyle = Effect.fn('wireWorkspaceStyle')(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  yield* writeText(
    root,
    'node_modules/@sqve/stomme-style/package.json',
    '{"name":"@sqve/stomme-style","type":"module","exports":{".":{"types":"./index.d.ts","default":"./index.mjs"}}}\n',
  );

  yield* writeText(
    root,
    'node_modules/@sqve/stomme-style/index.d.ts',
    `export * from ${JSON.stringify(styleModulePath)};\n`,
  );

  yield* writeText(
    root,
    'node_modules/@sqve/stomme-style/index.mjs',
    `export * from ${JSON.stringify(styleModuleUrl)};\n`,
  );

  for (const name of ['vite-plus', 'effect', '@types']) {
    yield* fileSystem.symlink(join(cliModules, name), join(root, 'node_modules', name));
  }
});

// On GitHub Actions the linter also prints a run summary when it finds nothing.
const summaryPattern = /^(?:Found \d+ warnings? and \d+ errors?\.|Finished in .*)$/u;

const diagnosticLines = (output: string) =>
  output.split('\n').filter((line) => line.trim() !== '' && !summaryPattern.test(line));

const lintGeneratedProject = Effect.fn('lintGeneratedProject')(function* (layersFlag: string) {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  const root = yield* writeProject({});
  const initArguments = ['init', '--name', 'demo', '--layers', layersFlag];

  const initRun = yield* runNode(entryPoint, initArguments, root, {
    STOMME_RELEASE_COMMIT: commit,
  });

  yield* wireWorkspaceStyle(root);
  yield* writeText(root, noteEditorPath, noteEditorSource);

  // Bound the spawned linter's threads so it does not starve parallel Vitest workers in this suite.
  const lintArguments = [
    'lint',
    '--threads=1',
    '--deny-warnings',
    '--',
    'vite.config.ts',
    noteEditorPath,
  ];

  const lintRun = yield* runNode(vitePlusBin, lintArguments, root, {
    AI_AGENT: 'init-test',
    CI: '1',
    GOMAXPROCS: '1',
    STOMME_STYLE: '1',
  });

  return { init: initRun, lint: lintRun };
});

it.effect(
  'stomme sync starts without the Redis peer',
  () =>
    Effect.gen(function* () {
      const loader = new URL('./fixtures/rejectRedis.mjs', import.meta.url);
      const environment = { NODE_OPTIONS: `--import=${loader.href}` };

      const result = yield* Effect.flatMap(writeProject(completeProject), (root) =>
        runNode(entryPoint, ['sync'], root, environment),
      );

      expect(result).toEqual({ exitCode: 0, stderr: '', stdout: '' });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme check exits 1 when a required file is missing',
  () =>
    Effect.gen(function* () {
      const { LICENSE: _removed, ...files } = completeProject;

      const root = yield* writeProject(files);
      const result = yield* runNode(entryPoint, ['check'], root);

      expect(result.stderr).toContain('LICENSE');
      expect(result.stderr).toContain('[required-part]');
      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme ocr-coverage prints the section on standard output and the status on standard error',
  () =>
    Effect.gen(function* () {
      const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/failed.json');
      const result = yield* runNode(entryPoint, ['ocr-coverage', fixture]);

      expect(result.stdout).toBe(
        [
          '### Review coverage',
          '',
          'The OCR review failed. OCR reviewed 0 of 1 selected file.',
          '',
          'Not reviewed:',
          '',
          '- `main.ts`: `provider`, `provider or subtask request failed`',
          '',
        ].join('\n'),
      );

      expect(result.stderr).toBe(
        [
          'stomme: OCR review failed: reviewed 0 of 1 selected file',
          'stomme: main.ts: not reviewed (provider: provider or subtask request failed)',
          '',
        ].join('\n'),
      );

      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme ocr-coverage exits 2 for a partial review',
  () =>
    Effect.gen(function* () {
      const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/partial.json');
      const result = yield* runNode(entryPoint, ['ocr-coverage', fixture]);

      expect(result.exitCode).toBe(2);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme init pins the commit from STOMME_RELEASE_COMMIT in a project that stomme check accepts',
  () =>
    Effect.gen(function* () {
      const commit = '0123456789abcdef0123456789abcdef01234567';

      const { init, check, workflow } = yield* Effect.gen(function* () {
        const root = yield* writeProject({});
        const environment = { STOMME_RELEASE_COMMIT: commit };

        const initRun = yield* runNode(entryPoint, ['init', '--name', 'demo'], root, environment);
        const checkRun = yield* runNode(entryPoint, ['check'], root);
        const syncWorkflow = readText(root, '.github/workflows/sync-update.yml');
        const written = yield* Effect.orElseSucceed(syncWorkflow, () => '');

        return { init: initRun, check: checkRun, workflow: written };
      });

      expect(init).toEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(check).toEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(workflow).toContain(`sync-update.yml@${commit} # v`);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme init refuses an empty STOMME_RELEASE_COMMIT and writes nothing',
  () =>
    Effect.gen(function* () {
      const { result, entries } = yield* Effect.gen(function* () {
        const root = yield* writeProject({});
        const fileSystem = yield* FileSystem.FileSystem;
        const environment = { STOMME_RELEASE_COMMIT: '' };
        const initRun = yield* runNode(entryPoint, ['init', '--name', 'demo'], root, environment);

        return { result: initRun, entries: yield* fileSystem.readDirectory(root) };
      });

      expect(result).toEqual({
        exitCode: 1,
        stderr: 'stomme: STOMME_RELEASE_COMMIT is empty [invalid-release-commit]\n',
        stdout: '',
      });

      expect(entries).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme init includes the effectUi lint preset only when the effect-ui layer is selected',
  () =>
    Effect.gen(function* () {
      const effectUi = yield* lintGeneratedProject('effect,effect-ui');
      const effectOnly = yield* lintGeneratedProject('effect');
      const effectOnlyDiagnostics = diagnosticLines(effectOnly.lint.stdout);

      const hasNoteEditorRule = (rule: string) =>
        effectOnlyDiagnostics.some(
          (line) => line.startsWith(`${noteEditorPath}:`) && line.includes(rule),
        );

      expect(effectUi.init).toEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(effectUi.lint.exitCode).toBe(0);
      expect(diagnosticLines(effectUi.lint.stdout)).toEqual([]);
      expect(effectUi.lint.stderr).toBe('');

      expect(effectOnly.init).toEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(effectOnly.lint.exitCode).toBe(1);

      expect(effectOnlyDiagnostics.every((line) => line.startsWith(`${noteEditorPath}:`))).toBe(
        true,
      );

      expect(hasNoteEditorRule('stomme-style(naming-convention)')).toBe(true);
      expect(hasNoteEditorRule('stomme-style(no-unnamed-arguments)')).toBe(true);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme init with the effect layer fails the type-check on globals an Effect service covers',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const initArguments = ['init', '--name', 'demo', '--layers', 'effect'];

      const environment = { STOMME_RELEASE_COMMIT: '0123456789abcdef0123456789abcdef01234567' };

      yield* runNode(entryPoint, initArguments, root, environment);

      const imports = "import { Data, Effect } from 'effect';";
      const source = [imports, ...Object.values(coveredGlobals), ''].join('\n');

      yield* wireWorkspaceStyle(root);
      yield* writeText(root, 'src/globals.ts', source);

      const typeCheck = yield* runNode(effectTypeCheckBin, ['tsc', '--noEmit'], root);

      const missing = Object.keys(coveredGlobals).filter(
        (name) => !typeCheck.stdout.includes(`effect(${name})`),
      );

      expect(missing).toEqual([]);
      expect(typeCheck.exitCode).not.toBe(0);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
