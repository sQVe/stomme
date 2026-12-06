import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { fileExists, readText } from '../../../cli/tests/fileTree.ts';
import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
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
const gate = ({
  pnpm = {},
  packages = [cliTarball],
  check = '',
  lint,
  files = (tool) => ({ 'stomme.toml': configWith(tool) }),
  read,
}: Gating) =>
  runOnDisk(
    Effect.gen(function* () {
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
    }),
  );

it('gateProject passes after it installs the tarballs, syncs and runs the full check of the project', async () => {
  const { outcome, calls, checked, tarballs } = await gate({});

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
});

it('gateProject overrides each tarball by exact package version', async () => {
  const { calls, tarballs } = await gate({ packages: [styleTarball, cliTarball] });
  const [set = ''] = calls;

  const written: unknown = JSON.parse(
    set.replace('config set --location project --json overrides ', ''),
  );

  expect(written).toEqual({
    '@sqve/stomme-ts-style@2.0.0': `file:${join(tarballs, styleTarball.file)}`,
    '@sqve/stomme@1.2.3': `file:${join(tarballs, cliTarball.file)}`,
  });
});

it('gateProject runs the full check with the arguments from stomme.toml', async () => {
  const { text } = await gate({ read: 'checked' });

  expect(text).toBe('all\n');
});

it('gateProject fails when it cannot install the packed imports plugin', async () => {
  const { outcome } = await gate({
    packages: [importsTarball, cliTarball],
    pnpm: { add: 'echo "cannot install imports"; exit 1' },
  });

  expect(outcome).toEqual({
    kind: 'failed',
    step: 'imports install',
    output: 'cannot install imports\n',
  });
});

it('gateProject passes when the imports lint reports the module boundary error', async () => {
  const { outcome } = await gate({
    packages: [importsTarball, cliTarball],
    lint: 'echo "stomme-imports(module-boundaries): forbidden import"; exit 1',
  });

  expect(outcome).toEqual({ kind: 'passed' });
});

it('gateProject fails when the imports lint reports no error', async () => {
  const { outcome } = await gate({ packages: [importsTarball, cliTarball], lint: 'exit 0' });

  expect(outcome).toMatchObject({ kind: 'failed', step: 'imports lint' });
});

it('gateProject fails when the imports lint exits with an unrelated error', async () => {
  const { outcome } = await gate({
    packages: [importsTarball, cliTarball],
    lint: 'echo "cannot load plugin" >&2; exit 1',
  });

  expect(outcome).toMatchObject({ kind: 'failed', step: 'imports lint' });
  expect(outcome).toHaveProperty('output', expect.stringContaining('cannot load plugin'));
});

it.each([
  { name: 'has no stomme.toml', files: () => ({ 'README.md': '' }) },
  {
    name: 'has a stomme.toml without a full check',
    files: () => ({ 'stomme.toml': 'schema = 1\n' }),
  },
])('gateProject fails at project and runs nothing in a project that $name', async ({ files }) => {
  const { outcome, calls, checked } = await gate({ files });

  expect(outcome).toMatchObject({ kind: 'failed', step: 'project' });
  expect(calls).toEqual([]);
  expect(checked).toBe(false);
});

it('gateProject leaves existing workflow calls intact before it installs', async () => {
  const call = '    uses: sQVe/stomme/.github/workflows/sync-update.yml@v0.2.0\n';

  const { text } = await gate({
    pnpm: { install: `cp ${syncWorkflow} seen-at-install` },
    files: (tool) => ({ 'stomme.toml': configWith(tool), [syncWorkflow]: call }),
    read: 'seen-at-install',
  });

  expect(text).toBe(call);
});

it('gateProject fails at install with the output and runs no sync and no check', async () => {
  const { outcome, calls, checked } = await gate({
    pnpm: { install: 'echo "no matching version"; exit 1' },
  });

  expect(outcome).toEqual({ kind: 'failed', step: 'install', output: 'no matching version\n' });
  expect(calls.at(-1)).toBe('install --no-frozen-lockfile');
  expect(checked).toBe(false);
});

it('gateProject fails at sync with the output and runs no check', async () => {
  const { outcome, checked } = await gate({ pnpm: { exec: 'echo "stomme: refused" >&2; exit 1' } });

  expect(outcome).toEqual({ kind: 'failed', step: 'sync', output: 'stomme: refused\n' });
  expect(checked).toBe(false);
});

it('gateProject fails at check with the output of the full check', async () => {
  const { outcome } = await gate({ check: 'echo "src/main.ts: broken"; exit 1' });

  expect(outcome).toEqual({ kind: 'failed', step: 'check', output: 'src/main.ts: broken\n' });
});

it('gateProject fails at candidate and runs nothing when the release lists no CLI tarball', async () => {
  const { outcome, calls, checked, tarballs } = await gate({ packages: [styleTarball] });

  expect(outcome).toMatchObject({ kind: 'failed', step: 'candidate' });
  expect(outcome).toHaveProperty('output', expect.stringContaining(tarballs));
  expect(calls).toEqual([]);
  expect(checked).toBe(false);
});
