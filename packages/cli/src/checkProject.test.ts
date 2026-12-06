import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { adrIndex, completeProject, minimalConfigText } from '../tests/completeProject.ts';
import { writeText } from '../tests/fileTree.ts';
import { fixtureRelease } from '../tests/fixtureRelease.ts';
import { pathsAndRules } from '../tests/pathsAndRules.ts';
import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkProject } from './checkProject.ts';
import { syncProject } from './sync/sync.ts';

type Files = Readonly<Record<string, string>>;

// Syncs a project with a valid `stomme.toml` first, then writes the files that drift from it.
const check = (files: Files, drift: Files = {}) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);

      yield* syncProject(root, fixtureRelease).pipe(
        Effect.catchTag('InstallationRefusal', () => Effect.void),
      );

      for (const [path, text] of Object.entries(drift)) {
        yield* writeText(root, path, text);
      }

      return pathsAndRules(yield* checkProject(root, fixtureRelease));
    }),
  );

const movingCall =
  'jobs:\n  review:\n    uses: sQVe/stomme/.github/workflows/ocr-review.yml@main\n';

const unpinnedManifest = '{"devDependencies":{"@sqve/stomme-ts-style":"^1.2.3"}}\n';

it('checkProject reports nothing for a complete project', async () => {
  expect(await check(completeProject)).toEqual([]);
});

it('checkProject reports the problems of every check in one run', async () => {
  const { LICENSE: _removed, ...rest } = completeProject;

  const files = {
    ...rest,
    'stomme.toml': `${minimalConfigText}\n[roles]\ncli = "src/tool"\nserver = "src/cli"\n`,
    'src/tool/tool.ts': '',
    'docs/adr/0001-one.md': '# One\n',
    'LICENSE/keep': '',
    '.github/workflows/review.yml': movingCall,
  };

  const problems = await check(files, {
    'docs/stomme/shared/coding.md': 'edited\n',
    'AGENTS.md': '# Project\n',
    'package.json': unpinnedManifest,
  });

  expect(problems).toEqual([
    ['docs/stomme/shared/coding.md', 'synced-files'],
    ['AGENTS.md', 'agents-block'],
    ['LICENSE', 'required-part'],
    ['package.json', 'package-pin'],
    ['docs/adr/0001-one.md', 'adr-heading'],
    ['src/tool', 'role-folder'],
    ['stomme.toml', 'role-name'],
    ['.github/workflows/review.yml', 'workflow-pin'],
  ]);
});

it('checkProject reads the ADRs in docs/adr and nowhere else', async () => {
  const problems = await check({
    ...completeProject,
    'docs/decisions/README.md': adrIndex,
    'docs/decisions/0001-one.md': '# One\n',
  });

  expect(problems).toEqual([]);
});

it('checkProject reports a project without a stomme.toml and still runs the other checks', async () => {
  const { 'stomme.toml': _removed, ...rest } = completeProject;

  const files = {
    ...rest,
    'docs/adr/0001-one.md': '# One\n',
    'package.json': unpinnedManifest,
    '.github/workflows/review.yml': movingCall,
  };

  expect(await check(files)).toEqual([
    ['stomme.toml', 'no-stomme'],
    ['package.json', 'package-pin'],
    ['docs/adr/0001-one.md', 'adr-heading'],
    ['.github/workflows/review.yml', 'workflow-pin'],
  ]);
});

it('checkProject checks no role and no synced file of a broken stomme.toml', async () => {
  const problems = await check({
    ...completeProject,
    'stomme.toml': `${minimalConfigText}version = "0.3.0"\n\n[roles]\nserver = "src/gone"\n`,
  });

  expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
});

it.each([
  { field: 'a role path', config: '[roles]\ncli = "src/\\u0000cli"\n' },
  {
    field: 'an extra document path',
    config: '[exceptions]\nextra_docs = ["docs/\\u0000vision.md"]\n',
  },
])('checkProject reports $field with a NUL byte alongside other findings', async ({ config }) => {
  const { LICENSE: _removed, ...rest } = completeProject;
  const files = { ...rest, 'stomme.toml': `${minimalConfigText}${config}` };

  await expect(check(files)).resolves.toEqual([
    ['stomme.toml', 'broken-installation'],
    ['LICENSE', 'required-part'],
  ]);
});
