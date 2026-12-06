import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { Scope } from 'effect';
import { afterEach, expect, it, vi } from 'vitest';

import { fileExists, readText } from '../../../cli/tests/fileTree.ts';
import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { fakeTool } from '../../tests/fakeTool.ts';
import { repositoryRoot } from '../repositoryRoot.ts';
import { writePackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { checkPin, pinRelease } from './releasePin.ts';
import { renderWorkflow } from './workflowDifference.ts';

interface Pinning {
  readonly packages?: readonly PackedPackage[];
  readonly add?: (stomme: string) => string;
}

const commit = '0123456789abcdef0123456789abcdef01234567';
const otherCommit = '89abcdef0123456789abcdef0123456789abcdef';
const version = '1.2.3';
const cliTarball = { name: '@sqve/stomme', version, file: 'sqve-stomme-1.2.3.tgz', publish: false };

const styleTarball = {
  name: '@sqve/stomme-ts-style',
  version: '2.0.0',
  file: 'style-2.0.0.tgz',
  publish: true,
};

const syncWorkflow = '.github/workflows/sync-update.yml';
const ocrWorkflow = '.github/workflows/ocr.yml';
const skeletonFolder = join(repositoryRoot, 'foundation/common/skeleton/files');

afterEach(() => {
  vi.unstubAllEnvs();
});

const rendered = (workflow: string, pinned: string) =>
  Effect.map(readText(skeletonFolder, workflow), (skeleton) =>
    renderWorkflow(skeleton, version, pinned),
  );

// A stomme that copies the workflows, pinned at the commits, into the folder it runs in.
const stommeWriting = (commits: { readonly sync: string; readonly ocr: string }) =>
  Effect.gen(function* () {
    const files = yield* writeProject({
      [syncWorkflow]: yield* rendered(syncWorkflow, commits.sync),
      [ocrWorkflow]: yield* rendered(ocrWorkflow, commits.ocr),
    });

    return yield* fakeTool(`cp -R '${files}/.' .`);
  });

// Runs the check with the fake stomme in a folder with the files.
const check = (
  stomme: Effect.Effect<string, unknown, FileSystem.FileSystem | Scope.Scope>,
  files: Readonly<Record<string, string>> = {},
) =>
  runOnDisk(
    Effect.gen(function* () {
      const folder = yield* writeProject(files);

      const outcome = yield* checkPin(repositoryRoot, {
        stomme: yield* stomme,
        version,
        commit,
        folder,
      });

      return { outcome, folder };
    }),
  );

it('checkPin passes when init writes both workflows pinned at the release commit', async () => {
  const { outcome } = await check(stommeWriting({ sync: commit, ocr: commit }));

  expect(outcome).toEqual({ kind: 'passed' });
});

it('checkPin fails at init with the error output when init fails', async () => {
  const { outcome } = await check(fakeTool('echo "stomme: boom" >&2\nexit 1'));

  expect(outcome).toEqual({ kind: 'failed', step: 'init', output: 'stomme: boom\n' });
});

it('checkPin fails at pin and names each workflow that init did not write', async () => {
  const { outcome, folder } = await check(fakeTool('exit 0'));

  expect(outcome).toMatchObject({ kind: 'failed', step: 'pin' });
  expect(outcome).toHaveProperty('output', expect.stringContaining(join(folder, syncWorkflow)));
  expect(outcome).toHaveProperty('output', expect.stringContaining(join(folder, ocrWorkflow)));
});

it('checkPin fails at pin and names only the workflow that differs', async () => {
  const { outcome, folder } = await check(stommeWriting({ sync: commit, ocr: otherCommit }));

  expect(outcome).toMatchObject({ kind: 'failed', step: 'pin' });
  expect(outcome).toHaveProperty('output', expect.stringContaining(join(folder, ocrWorkflow)));
  expect(outcome).toHaveProperty('output', expect.not.stringContaining(syncWorkflow));
});

it('checkPin fails at folder, runs no init and keeps the file in a folder that is not empty', async () => {
  const { outcome, kept, hasMarker } = await runOnDisk(
    Effect.gen(function* () {
      const folder = yield* writeProject({ 'keep.txt': 'previous run' });
      const stomme = yield* fakeTool('touch ran');
      const result = yield* checkPin(repositoryRoot, { stomme, version, commit, folder });

      return {
        outcome: result,
        kept: yield* readText(folder, 'keep.txt'),
        hasMarker: yield* fileExists(folder, 'ran'),
      };
    }),
  );

  expect(outcome).toMatchObject({ kind: 'failed', step: 'folder' });
  expect(kept).toBe('previous run');
  expect(hasMarker).toBe(false);
});

it('checkPin fails at folder and names a folder that cannot be read', async () => {
  const { outcome, missing } = await runOnDisk(
    Effect.gen(function* () {
      const folder = join(yield* writeProject({}), 'missing');
      const stomme = yield* fakeTool('exit 0');

      return {
        outcome: yield* checkPin(repositoryRoot, { stomme, version, commit, folder }),
        missing: folder,
      };
    }),
  );

  expect(outcome).toMatchObject({ kind: 'failed', step: 'folder' });
  expect(outcome).toHaveProperty('output', expect.stringContaining(missing));
});

it('checkPin runs `init --name gate` in the folder without the commit override', async () => {
  vi.stubEnv('STOMME_RELEASE_COMMIT', otherCommit);

  const report = [
    'echo "arguments: $*" >&2',
    'echo "override: $(printenv STOMME_RELEASE_COMMIT || echo unset)" >&2',
    'echo "folder: $(pwd -P)" >&2',
    'exit 1',
  ].join('\n');

  const { outcome, realFolder } = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* writeProject({});
      const stomme = yield* fakeTool(report);

      return {
        outcome: yield* checkPin(repositoryRoot, { stomme, version, commit, folder }),
        realFolder: yield* fileSystem.realPath(folder),
      };
    }),
  );

  expect(outcome).toEqual({
    kind: 'failed',
    step: 'init',
    output: `arguments: init --name gate\noverride: unset\nfolder: ${realFolder}\n`,
  });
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
      const stomme = yield* stommeWriting({ sync: commit, ocr: commit });

      yield* writePackedPackages(tarballs, packages);

      const outcome = yield* pinRelease(repositoryRoot, {
        pnpm: yield* fakeTool(add(stomme)),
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
