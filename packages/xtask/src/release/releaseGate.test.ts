import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { fileExists, readText } from '../../../cli/tests/fileTree.ts';
import { spawnedTestTimeout } from '../../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { fakeTool } from '../../tests/fakeTool.ts';
import { writePackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { gateProject } from './releaseGate.ts';

interface FakePnpm {
  readonly add?: string;
  // Shell lines that run for `pnpm install` and `pnpm exec`.
  readonly install?: string;
  readonly exec?: string;
}

interface Gating {
  readonly pnpm?: FakePnpm;
  readonly packages?: readonly PackedPackage[];
  // Shell lines of the project's full check.
  readonly check?: string;
  readonly lint?: string;
  readonly files?: (check: string) => Readonly<Record<string, string>>;
  // A file of the project to read back after the run.
  readonly read?: string;
}

const cliTarball = {
  name: '@sqve/stomme',
  version: '1.2.3',
  file: 'sqve-stomme-1.2.3.tgz',
  publish: false,
};

const styleTarball = {
  name: '@sqve/stomme-ts-style',
  version: '2.0.0',
  file: 'style-2.0.0.tgz',
  publish: true,
};

const importsTarball = {
  name: '@sqve/stomme-ts-imports',
  version: '0.2.14',
  file: 'imports-0.2.14.tgz',
  publish: true,
};

const syncWorkflow = '.github/workflows/sync-update.yml';

// A pnpm that appends each call to `calls` in the folder it runs in.
const fakePnpm = ({ add = '', install = '', exec = '' }: FakePnpm) =>
  fakeTool(
    [
      'echo "$*" >> calls',
      'case "$1" in',
      `  add) : ; ${add} ;;`,
      `  install) : ; ${install} ;;`,
      `  exec) : ; ${exec} ;;`,
      'esac',
    ].join('\n'),
  );

const configWith = (check: string) => `schema = 1\nfull_check = ["${check}", "all"]\n`;

// Gates a project with the files and returns the outcome with what the run left behind.
const gate = Effect.fn('gate')(function* ({
  pnpm = {},
  packages = [cliTarball],
  check = '',
  lint,
  files = (tool) => ({ 'stomme.toml': configWith(tool) }),
  read,
}: Gating) {
  const tarballs = yield* writeProject({});
  const checkTool = yield* fakeTool(`echo "$*" >> checked\n${check}`);
  const folder = yield* writeProject(files(checkTool));

  if (lint !== undefined) {
    const fileSystem = yield* FileSystem.FileSystem;
    const lintTool = yield* fakeTool(lint);

    yield* fileSystem.makeDirectory(join(folder, 'node_modules/.bin'), { recursive: true });
    yield* fileSystem.symlink(lintTool, join(folder, 'node_modules/.bin/vp'));
  }

  yield* writePackedPackages(tarballs, packages);

  const outcome = yield* gateProject({
    pnpm: yield* fakePnpm(pnpm),
    tarballs,
    folder,
  });

  const hasCalls = yield* fileExists(folder, 'calls');

  return {
    outcome,
    tarballs,
    calls: hasCalls ? (yield* readText(folder, 'calls')).trimEnd().split('\n') : [],
    checked: yield* fileExists(folder, 'checked'),
    text: read === undefined ? undefined : yield* readText(folder, read),
  };
});

it.effect(
  'gateProject passes after it installs the tarballs, syncs and runs the full check of the project',
  () =>
    Effect.gen(function* () {
      const { outcome, calls, checked, tarballs } = yield* gate({});

      const overrides = JSON.stringify({
        '@sqve/stomme@1.2.3': `file:${join(tarballs, cliTarball.file)}`,
      });

      expect(outcome).toEqual({ kind: 'passed' });
      expect(checked).toBe(true);

      expect(calls).toEqual([
        `config set --location project --json overrides ${overrides}`,
        'install --no-frozen-lockfile',
        'exec stomme sync',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject overrides each tarball by exact package version',
  () =>
    Effect.gen(function* () {
      const { calls, tarballs } = yield* gate({ packages: [styleTarball, cliTarball] });
      const [set = ''] = calls;

      const written: unknown = JSON.parse(
        set.replace('config set --location project --json overrides ', ''),
      );

      expect(written).toEqual({
        '@sqve/stomme-ts-style@2.0.0': `file:${join(tarballs, styleTarball.file)}`,
        '@sqve/stomme@1.2.3': `file:${join(tarballs, cliTarball.file)}`,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject runs the full check with the arguments from stomme.toml',
  () =>
    Effect.gen(function* () {
      const { text } = yield* gate({ read: 'checked' });

      expect(text).toBe('all\n');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails when it cannot install the packed imports plugin',
  () =>
    Effect.gen(function* () {
      const { outcome } = yield* gate({
        packages: [importsTarball, cliTarball],
        pnpm: { add: 'echo "cannot install imports"; exit 1' },
      });

      expect(outcome).toEqual({
        kind: 'failed',
        step: 'imports install',
        output: 'cannot install imports\n',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject passes when the imports lint reports the module boundary error',
  () =>
    Effect.gen(function* () {
      const { outcome } = yield* gate({
        packages: [importsTarball, cliTarball],
        lint: 'echo "stomme-imports(module-boundaries): forbidden import"; exit 1',
      });

      expect(outcome).toEqual({ kind: 'passed' });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails when the imports lint reports no error',
  () =>
    Effect.gen(function* () {
      const { outcome } = yield* gate({ packages: [importsTarball, cliTarball], lint: 'exit 0' });

      expect(outcome).toMatchObject({ kind: 'failed', step: 'imports lint' });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails when the imports lint exits with an unrelated error',
  () =>
    Effect.gen(function* () {
      const { outcome } = yield* gate({
        packages: [importsTarball, cliTarball],
        lint: 'echo "cannot load plugin" >&2; exit 1',
      });

      expect(outcome).toMatchObject({ kind: 'failed', step: 'imports lint' });
      expect(outcome).toHaveProperty('output', expect.stringContaining('cannot load plugin'));
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'has no stomme.toml', files: () => ({ 'README.md': '' }) },
  {
    name: 'has a stomme.toml without a full check',
    files: () => ({ 'stomme.toml': 'schema = 1\n' }),
  },
])(
  'gateProject fails at project and runs nothing in a project that $name',
  ({ files }) =>
    Effect.gen(function* () {
      const { outcome, calls, checked } = yield* gate({ files });

      expect(outcome).toMatchObject({ kind: 'failed', step: 'project' });
      expect(calls).toEqual([]);
      expect(checked).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject leaves existing workflow calls intact before it installs',
  () =>
    Effect.gen(function* () {
      const call = '    uses: sQVe/stomme/.github/workflows/sync-update.yml@v0.2.0\n';

      const { text } = yield* gate({
        pnpm: { install: `cp ${syncWorkflow} seen-at-install` },
        files: (tool) => ({ 'stomme.toml': configWith(tool), [syncWorkflow]: call }),
        read: 'seen-at-install',
      });

      expect(text).toBe(call);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails at install with the output and runs no sync and no check',
  () =>
    Effect.gen(function* () {
      const { outcome, calls, checked } = yield* gate({
        pnpm: { install: 'echo "no matching version"; exit 1' },
      });

      expect(outcome).toEqual({ kind: 'failed', step: 'install', output: 'no matching version\n' });
      expect(calls.at(-1)).toBe('install --no-frozen-lockfile');
      expect(checked).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails at sync with the output and runs no check',
  () =>
    Effect.gen(function* () {
      const { outcome, checked } = yield* gate({
        pnpm: { exec: 'echo "stomme: refused" >&2; exit 1' },
      });

      expect(outcome).toEqual({ kind: 'failed', step: 'sync', output: 'stomme: refused\n' });
      expect(checked).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails at check with the output of the full check',
  () =>
    Effect.gen(function* () {
      const { outcome } = yield* gate({ check: 'echo "src/main.ts: broken"; exit 1' });

      expect(outcome).toEqual({ kind: 'failed', step: 'check', output: 'src/main.ts: broken\n' });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'gateProject fails at candidate and runs nothing when the release lists no CLI tarball',
  () =>
    Effect.gen(function* () {
      const { outcome, calls, checked, tarballs } = yield* gate({ packages: [styleTarball] });

      expect(outcome).toMatchObject({ kind: 'failed', step: 'candidate' });
      expect(outcome).toHaveProperty('output', expect.stringContaining(tarballs));
      expect(calls).toEqual([]);
      expect(checked).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
