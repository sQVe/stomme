import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { fileExists, readText } from '../../../cli/tests/fileTree.ts';
import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { fakeTool } from '../../tests/fakeTool.ts';
import { repositoryRoot } from '../repositoryRoot.ts';
import { writePackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { gateProject, pinRelease } from './releaseGate.ts';
import { renderWorkflow } from './workflowDifference.ts';

interface FakePnpm {
  // What `pnpm config get` prints: the overrides the project already has.
  readonly overrides?: string;
  // Shell lines that run for `pnpm add`, `pnpm install` and `pnpm exec`.
  readonly add?: string;
  readonly install?: string;
  readonly exec?: string;
}

interface Gating {
  readonly pnpm?: FakePnpm;
  readonly packages?: readonly PackedPackage[];
  // Shell lines of the project's full check.
  readonly check?: string;
  readonly files?: (check: string) => Readonly<Record<string, string>>;
  // A file of the project to read back after the run.
  readonly read?: string;
}

interface Pinning {
  readonly packages?: readonly PackedPackage[];
  readonly add?: (stomme: string) => string;
}

const commit = '0123456789abcdef0123456789abcdef01234567';
const version = '1.2.3';
const cliTarball = { name: '@sqve/stomme', version, file: 'sqve-stomme-1.2.3.tgz' };
const styleTarball = { name: '@sqve/stomme-ts-style', version: '2.0.0', file: 'style-2.0.0.tgz' };
const syncWorkflow = '.github/workflows/sync-update.yml';
const ocrWorkflow = '.github/workflows/ocr.yml';

// A pnpm that appends each call to `calls` in the folder it runs in.
const fakePnpm = ({ overrides = 'null', add = '', install = '', exec = '' }: FakePnpm) =>
  fakeTool(
    [
      'echo "$*" >> calls',
      'case "$1" in',
      `  config) if [ "$2" = get ]; then echo '${overrides}'; fi ;;`,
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
  files = (tool) => ({ 'stomme.toml': configWith(tool) }),
  read,
}: Gating) =>
  runOnDisk(
    Effect.gen(function* () {
      const tarballs = yield* writeProject({});
      const checkTool = yield* fakeTool(`echo "$*" >> checked\n${check}`);
      const folder = yield* writeProject(files(checkTool));

      yield* writePackedPackages(tarballs, packages);

      const outcome = yield* gateProject({
        pnpm: yield* fakePnpm(pnpm),
        tarballs,
        commit,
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
    'config get --json overrides',
    `config set --location project --json overrides ${overrides}`,
    'install --no-frozen-lockfile',
    'exec stomme sync',
  ]);
});

it('gateProject overrides each package at the version of its tarball and keeps the overrides of the project', async () => {
  const { calls, tarballs } = await gate({
    pnpm: { overrides: '{ "vite": "npm:other@1.0.0" }' },
    packages: [styleTarball, cliTarball],
  });

  const [, set = ''] = calls;

  const written: unknown = JSON.parse(
    set.replace('config set --location project --json overrides ', ''),
  );

  expect(written).toEqual({
    vite: 'npm:other@1.0.0',
    '@sqve/stomme-ts-style@2.0.0': `file:${join(tarballs, styleTarball.file)}`,
    '@sqve/stomme@1.2.3': `file:${join(tarballs, cliTarball.file)}`,
  });
});

it('gateProject runs the full check with the arguments from stomme.toml', async () => {
  const { text } = await gate({ read: 'checked' });

  expect(text).toBe('all\n');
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

it('gateProject moves the workflow calls to the release commit before it installs', async () => {
  const call = '    uses: sQVe/stomme/.github/workflows/sync-update.yml@v0.2.0\n';

  const { text } = await gate({
    pnpm: { install: `cp ${syncWorkflow} seen-at-install` },
    files: (tool) => ({ 'stomme.toml': configWith(tool), [syncWorkflow]: call }),
    read: 'seen-at-install',
  });

  expect(text).toBe(
    `    uses: sQVe/stomme/.github/workflows/sync-update.yml@${commit} # v${version}\n`,
  );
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

// A stomme that writes both workflows pinned at the release commit.
const pinnedStomme = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const skeletons = join(repositoryRoot, 'foundation/common/skeleton/files');
  const sync = yield* fileSystem.readFileString(join(skeletons, syncWorkflow));
  const ocr = yield* fileSystem.readFileString(join(skeletons, ocrWorkflow));

  const files = yield* writeProject({
    [syncWorkflow]: renderWorkflow(sync, version, commit),
    [ocrWorkflow]: renderWorkflow(ocr, version, commit),
  });

  return yield* fakeTool(`cp -R '${files}/.' .`);
});

const installStomme = (stomme: string) =>
  `mkdir -p node_modules/.bin && cp '${stomme}' node_modules/.bin/stomme && pwd -P > '${stomme}.installed-in'`;

// Checks the pin of a release with the tarballs, in an empty folder.
const pin = ({ packages = [cliTarball], add = installStomme }: Pinning) =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const tarballs = yield* writeProject({});
      const folder = yield* writeProject({});
      const stomme = yield* pinnedStomme;

      yield* writePackedPackages(tarballs, packages);

      const outcome = yield* pinRelease(repositoryRoot, {
        pnpm: yield* fakePnpm({ add: add(stomme) }),
        tarballs,
        commit,
        folder,
      });

      const marker = `${stomme}.installed-in`;
      const wasInstalled = yield* fileSystem.exists(marker);

      return {
        outcome,
        tarballs,
        folder: yield* fileSystem.realPath(folder),
        entries: (yield* fileSystem.readDirectory(folder)).toSorted(),
        installedIn: wasInstalled ? (yield* fileSystem.readFileString(marker)).trim() : undefined,
      };
    }),
  );

it('pinRelease installs the CLI tarball outside the folder and passes when its init pins the release commit', async () => {
  const { outcome, folder, entries, installedIn } = await pin({});

  expect(outcome).toEqual({ kind: 'passed' });
  expect(entries).toEqual(['.github']);
  expect(installedIn).toBeDefined();
  expect(installedIn).not.toBe(folder);
});

it('pinRelease fails at candidate when the release lists no CLI tarball', async () => {
  const { outcome, tarballs, entries } = await pin({ packages: [styleTarball] });

  expect(outcome).toMatchObject({ kind: 'failed', step: 'candidate' });
  expect(outcome).toHaveProperty('output', expect.stringContaining(tarballs));
  expect(entries).toEqual([]);
});

it('pinRelease fails at candidate with the output when the CLI tarball cannot be installed', async () => {
  const { outcome, entries } = await pin({ add: () => 'echo "bad tarball"; exit 1' });

  expect(outcome).toEqual({ kind: 'failed', step: 'candidate', output: 'bad tarball\n' });
  expect(entries).toEqual([]);
});
