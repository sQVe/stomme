import { basename, matchesGlob } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import {
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  PlatformError,
  Result,
  Schema,
  Stream,
} from 'effect';
import type { Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { fileExists, snapshot } from '../../tests/fileTree.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { checkProject } from '../checkProject.ts';
import { targetBranch } from '../git/targetBranch.ts';
import { layerRequires, layers } from '../layer/layer.ts';
import { readRelease } from '../sync/foundation.ts';
import type { Release } from '../sync/foundation.ts';
import { recordPath } from '../sync/record.ts';
import { DirectoryEntries, directoryEntriesLayer } from './directoryEntries.ts';
import { initProject } from './init.ts';
import { InitRefusal } from './refusal.ts';

type Step<Value> = (
  root: string,
  release: Release,
) => Effect.Effect<
  Value,
  unknown,
  ChildProcessSpawner.ChildProcessSpawner | DirectoryEntries | FileSystem.FileSystem | Scope.Scope
>;

const services = Layer.merge(NodeServices.layer, directoryEntriesLayer);

const commit = '0123456789abcdef0123456789abcdef01234567';
const withCommit = ConfigProvider.fromEnvRecord({ STOMME_RELEASE_COMMIT: commit });

// Runs the step in a folder with the given files, against the package's own starters.
const inFolder = Effect.fn('inFolder')(function* <Value>(
  files: Readonly<Record<string, string>>,
  step: Step<Value>,
) {
  const root = yield* writeProject(files);
  const release = yield* readRelease;

  return yield* Effect.provideService(
    step(root, release),
    ConfigProvider.ConfigProvider,
    withCommit,
  );
});

const refusalOf = (result: Result.Result<unknown, unknown>) =>
  Result.isFailure(result) && result.failure instanceof InitRefusal
    ? result.failure.refusal
    : undefined;

// The text of each file under the folder, keyed by path.
const textsIn = (folder: string) =>
  Effect.map(snapshot(folder), (files) => {
    const texts = Object.entries(files).map(([path, entry]) => {
      const text = entry.slice(entry.indexOf(' ') + 1);

      return [path, text] as const;
    });

    return Object.fromEntries(texts);
  });

const withRequired = layers.map((layer) => [...layerRequires[layer], layer]);
const selections = [[], ...withRequired, [...layers]].map((selected) => ({ selected }));

it.effect.each(selections)(
  'initProject with the layers $selected writes a project that passes stomme check',
  ({ selected }) =>
    Effect.gen(function* () {
      const result = yield* inFolder({}, (root, release) =>
        Effect.gen(function* () {
          yield* initProject(root, { name: 'demo', layers: selected }, release);

          return {
            problems: yield* checkProject(
              root,
              release,
              targetBranch(undefined, undefined),
              undefined,
            ),
            files: yield* textsIn(root),
          };
        }),
      );

      expect(result.problems).toEqual([]);
      expect(result.files['stomme.toml']).toContain('full_check = ["pnpm", "run", "check"]');
    }).pipe(Effect.provide(services)),
);

it.effect('initProject with the effect layer makes Effect suggestions fail the type-check', () =>
  Effect.gen(function* () {
    const files = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers: ['effect'] }, release);

        return yield* textsIn(root);
      }),
    );

    const manifest: unknown = JSON.parse(files['package.json'] ?? '{}');
    const tsconfig: unknown = JSON.parse(files['tsconfig.json'] ?? '{}');

    expect(manifest).toHaveProperty('scripts.typecheck', 'effect-tsgo tsc --noEmit');

    expect(tsconfig).toHaveProperty(
      'compilerOptions.plugins',
      expect.arrayContaining([
        expect.objectContaining({
          name: '@effect/language-service',
          ignoreEffectSuggestionsInTscExitCode: false,
        }),
      ]),
    );
  }).pipe(Effect.provide(services)),
);

const quoted = (text: string): string[] =>
  [...text.matchAll(/'([^']+)'/gu)].map(([, glob]) => glob ?? '');

const testGlobs = (viteConfig: string): string[] =>
  quoted(/test: \{\s*include: \[([^\]]*)\]/u.exec(viteConfig)?.[1] ?? '');

const decodeTsconfig = Schema.decodeUnknownSync(
  Schema.Struct({ include: Schema.Array(Schema.String) }),
);

const matchesAny = (path: string, globs: readonly string[]): boolean =>
  globs.some((glob) => matchesGlob(path, glob));

it.effect('initProject runs and type-checks a law check in tests/laws', () =>
  Effect.gen(function* () {
    const files = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers: [] }, release);

        return yield* textsIn(root);
      }),
    );

    const lawCheck = 'tests/laws/keepFiles.test.ts';
    const tsconfig = decodeTsconfig(JSON.parse(files['tsconfig.json'] ?? '{}'));

    expect(matchesAny(lawCheck, testGlobs(files['vite.config.ts'] ?? ''))).toBe(true);
    expect(matchesAny(lawCheck, tsconfig.include)).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.effect('initProject adds the effectUi preset to vite.config.ts only with effect-ui', () =>
  Effect.gen(function* () {
    const withEffectUi = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers: ['effect', 'effect-ui'] }, release);

        return yield* textsIn(root);
      }),
    );

    const withoutEffectUi = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers: ['effect'] }, release);

        return yield* textsIn(root);
      }),
    );

    expect(withEffectUi['vite.config.ts']).toContain(
      "import { effectUi, format, lint, react, vitest } from '@sqve/stomme-style';",
    );

    expect(withEffectUi['vite.config.ts']).toContain('extends: [lint, react, vitest, effectUi],');
    expect(withoutEffectUi['vite.config.ts']).not.toContain('effectUi');
    expect(withoutEffectUi['vite.config.ts']).toContain('extends: [lint, react, vitest],');
  }).pipe(Effect.provide(services)),
);

it.effect(
  'initProject pins the sync and the OCR workflow to the release commit with the version',
  () =>
    Effect.gen(function* () {
      const { files, version } = yield* inFolder({}, (root, release) =>
        Effect.gen(function* () {
          yield* initProject(root, { name: 'demo', layers: [] }, release);

          return { files: yield* textsIn(root), version: release.version };
        }),
      );

      const workflows = 'uses: sQVe/stomme/.github/workflows';
      const sync = `${workflows}/sync-update.yml@${commit} # v${version}\n`;
      const ocr = `${workflows}/ocr-review.yml@${commit} # v${version}\n`;

      expect(files['.github/workflows/sync-update.yml']).toContain(sync);
      expect(files['.github/workflows/ocr.yml']).toContain(ocr);
    }).pipe(Effect.provide(services)),
);

it.effect('initProject installs stomme as an exact devDependency and through no other tool', () =>
  Effect.gen(function* () {
    const { files, version } = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers }, release);

        return { files: yield* textsIn(root), version: release.version };
      }),
    );

    const manifest: unknown = JSON.parse(files['package.json'] ?? 'null');

    expect(manifest).toMatchObject({ devDependencies: { '@sqve/stomme': version } });
    expect(files['mise.toml']).toContain('node =');
    expect(files['mise.toml']).not.toContain('sQVe/stomme');
    expect(files['docs/development.md']).not.toContain('`stomme` binary');
  }).pipe(Effect.provide(services)),
);

it.effect('initProject leaves no placeholder, for every layer', () =>
  Effect.gen(function* () {
    const files = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers }, release);

        return yield* snapshot(root);
      }),
    );

    const paths = Object.keys(files);
    const placeholder = /\{\{(?:name|version|commit|styleImports|lintPresets)\}\}/u;
    const unfilled = paths.filter((path) => placeholder.test(`${path} ${files[path]}`));

    expect(unfilled).toEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect('initProject refuses a folder with an entry other than .git and writes nothing', () =>
  Effect.gen(function* () {
    const { refusal, before, after } = yield* inFolder(
      { '.git/HEAD': 'ref: refs/heads/main\n', 'notes.txt': 'keep\n' },
      (root, release) =>
        Effect.gen(function* () {
          const untouched = yield* snapshot(root);
          const run = initProject(root, { name: 'demo', layers: [] }, release);
          const outcome = yield* Effect.result(run);

          return { refusal: refusalOf(outcome), before: untouched, after: yield* snapshot(root) };
        }),
    );

    expect(refusal).toEqual({ reason: 'not-empty', path: 'notes.txt' });
    expect(after).toEqual(before);
  }).pipe(Effect.provide(services)),
);

it.effect('initProject stops reading the folder at the first entry other than .git', () =>
  Effect.gen(function* () {
    const entries = ['.git', 'notes.txt', 'later.txt'];
    const read: string[] = [];

    const names = function* () {
      for (const entry of entries) {
        read.push(entry);
        yield entry;
      }
    };

    const { refusal, before, after } = yield* inFolder(
      { '.git/HEAD': 'ref: refs/heads/main\n', 'notes.txt': 'keep', 'later.txt': 'keep' },
      (root, release) =>
        Effect.gen(function* () {
          const untouched = yield* snapshot(root);
          const run = initProject(root, { name: 'demo', layers: [] }, release);

          const limited = Effect.updateService(run, DirectoryEntries, (directory) => ({
            ...directory,
            readNames: () => Stream.fromIteratorSucceed(names(), 1),
          }));

          const outcome = yield* Effect.result(limited);

          return { refusal: refusalOf(outcome), before: untouched, after: yield* snapshot(root) };
        }),
    );

    expect(refusal).toEqual({ reason: 'not-empty', path: 'notes.txt' });
    expect(read).toEqual(['.git', 'notes.txt']);
    expect(after).toEqual(before);
  }).pipe(Effect.provide(services)),
);

it.effect('initProject accepts a folder that holds only .git', () =>
  Effect.gen(function* () {
    const hasConfig = yield* inFolder({ '.git/HEAD': 'ref: refs/heads/main\n' }, (root, release) =>
      Effect.gen(function* () {
        yield* initProject(root, { name: 'demo', layers: [] }, release);

        return yield* fileExists(root, 'stomme.toml');
      }),
    );

    expect(hasConfig).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.effect('initProject fails with the error of a starter write that fails, and does not sync', () =>
  Effect.gen(function* () {
    const denied = PlatformError.systemError({
      _tag: 'PermissionDenied',
      module: 'FileSystem',
      method: 'writeFile',
      pathOrDescriptor: 'LICENSE',
    });

    const denyingLicense = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      writeFileString: (path, data, options) =>
        basename(path).endsWith('LICENSE')
          ? Effect.fail(denied)
          : fileSystem.writeFileString(path, data, options),
    });

    const { result, hasLicense, hasRecord } = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        const run = initProject(root, { name: 'demo', layers: [] }, release);
        const denying = Effect.updateService(run, FileSystem.FileSystem, denyingLicense);

        return {
          result: yield* Effect.result(denying),
          hasLicense: yield* fileExists(root, 'LICENSE'),
          hasRecord: yield* fileExists(root, recordPath),
        };
      }),
    );

    expect(result).toEqual(Result.fail(denied));
    expect(hasLicense).toBe(false);
    expect(hasRecord).toBe(false);
  }).pipe(Effect.provide(services)),
);

it.effect('initProject refuses without a release commit and writes nothing', () =>
  Effect.gen(function* () {
    const noVariables = ConfigProvider.fromEnvRecord({});

    const { refusal, files } = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        const run = initProject(root, { name: 'demo', layers: [] }, release);

        const result = yield* Effect.result(
          Effect.provideService(run, ConfigProvider.ConfigProvider, noVariables),
        );

        return { refusal: refusalOf(result), files: yield* snapshot(root) };
      }),
    );

    expect(refusal).toMatchObject({ reason: 'unknown-release-commit' });
    expect(files).toEqual({});
  }).pipe(Effect.provide(services)),
);

const clashingFoundation = {
  'common/skeleton/files/AGENTS.md': '# {{name}}\n',
  'languages/typescript/skeleton/merge/package.json': '{ "scripts": { "check": "one" } }',
  'layers/effect/skeleton/merge/package.json': '{ "scripts": { "check": "two" } }',
};

it.effect('initProject refuses starters that clash and writes nothing', () =>
  Effect.gen(function* () {
    const { refusal, files } = yield* inFolder({}, (root, release) =>
      Effect.gen(function* () {
        const foundation = yield* writeProject(clashingFoundation);

        const run = initProject(
          root,
          { name: 'demo', layers: ['effect'] },
          { ...release, foundation },
        );

        const result = yield* Effect.result(run);

        return { refusal: refusalOf(result), files: yield* snapshot(root) };
      }),
    );

    expect(refusal).toMatchObject({
      reason: 'merge-clash',
      path: 'package.json',
      second: 'effect',
    });

    expect(files).toEqual({});
  }).pipe(Effect.provide(services)),
);
