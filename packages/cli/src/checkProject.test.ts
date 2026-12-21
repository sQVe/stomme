import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { adrIndex, completeProject, minimalConfigText } from '../tests/completeProject.ts';
import { writeText } from '../tests/fileTree.ts';
import { fixtureRelease } from '../tests/fixtureRelease.ts';
import { commitAll, git, initRepository } from '../tests/gitRepository.ts';
import { pathsAndRules } from '../tests/pathsAndRules.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkProject, lawComparisonProblems } from './checkProject.ts';
import { LawComparisonFailed } from './lawChange.ts';
import type { Problem } from './problem.ts';
import { readRelease } from './sync/foundation.ts';
import type { Release } from './sync/foundation.ts';
import { syncProject } from './sync/sync.ts';
import { targetBranch } from './targetBranch.ts';

type Files = Readonly<Record<string, string>>;

// Syncs a project with a valid `stomme.toml` first, then writes the files that drift from it.
const checkedProblems = Effect.fn('checkedProblems')(function* (
  files: Files,
  drift: Files = {},
  release: Release = fixtureRelease,
) {
  const root = yield* writeProject(files);

  yield* syncProject(root, release).pipe(Effect.catchTag('InstallationRefusal', () => Effect.void));

  for (const [path, text] of Object.entries(drift)) {
    yield* writeText(root, path, text);
  }

  return yield* checkProject(root, release, targetBranch(undefined, undefined), undefined);
});

// Checks the project in a repository whose target branch holds the same files, so recorded
// violations do not grow.
const checkedAgainstItself = Effect.fn('checkedAgainstItself')(function* (
  files: Files,
  release: Release = fixtureRelease,
) {
  const root = yield* writeProject(files);

  yield* syncProject(root, release).pipe(Effect.catchTag('InstallationRefusal', () => Effect.void));
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

  return yield* checkProject(root, release, targetBranch(undefined, undefined), undefined);
});

const check = Effect.fn('check')(function* (
  files: Files,
  drift: Files = {},
  release: Release = fixtureRelease,
) {
  return pathsAndRules(yield* checkedProblems(files, drift, release));
});

const movingCall =
  'jobs:\n  review:\n    uses: sQVe/stomme/.github/workflows/ocr-review.yml@main\n';

const unpinnedManifest = '{"devDependencies":{"@sqve/stomme-style":"^1.2.3"}}\n';

it.effect('checkProject reports nothing for a complete project', () =>
  Effect.gen(function* () {
    const problems = yield* check(completeProject);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkProject reports a declared @sqve/stomme that is not the exact running version',
  () =>
    Effect.gen(function* () {
      const manifest = `{"devDependencies":{"@sqve/stomme":"^${fixtureRelease.version}"}}\n`;
      const problems = yield* check(completeProject, { 'package.json': manifest });

      expect(problems).toEqual([['package.json', 'package-pin']]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject accepts a declared @sqve/stomme pinned to the exact running version', () =>
  Effect.gen(function* () {
    const manifest = `{"devDependencies":{"@sqve/stomme":"${fixtureRelease.version}"}}\n`;
    const problems = yield* check(completeProject, { 'package.json': manifest });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject reports a module row that sorts before its predecessor', () =>
  Effect.gen(function* () {
    const problems = yield* checkedProblems({
      ...completeProject,
      'stomme.toml': `${minimalConfigText}
[modules.errors]
path = "src/errors.ts"

[modules.config]
path = "src/config.ts"
`,
      'src/errors.ts': '',
      'src/config.ts': '',
    });

    expect(problems).toMatchObject([
      { rule: 'module-table-order', path: 'stomme.toml', key: 'config:row' },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject accepts numeric module names in lexicographic source order', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'stomme.toml': `${minimalConfigText}
[modules.12]
path = "src/twelve.ts"

[modules.3]
path = "src/three.ts"
`,
      'src/twelve.ts': '',
      'src/three.ts': '',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject sorts a public list by its written paths', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'stomme.toml': `${minimalConfigText}
[modules.config]
path = "src/config"
public = ["./src/config/z.ts", "src/config/a.ts"]
`,
      'src/config/config.ts': '',
      'src/config/a.ts': '',
      'src/config/z.ts': '',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject still requires other parts for a private project', () =>
  Effect.gen(function* () {
    const {
      LICENSE: _license,
      'docs/development.md': _development,
      'renovate.json': _renovate,
      ...files
    } = completeProject;

    const problems = yield* check({ ...files, 'package.json': '{"private":true}' });

    expect(problems).toEqual([
      ['docs/development.md', 'required-part'],
      ['renovate.json', 'required-part'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject skips LICENSE for a private manifest with a broken pin', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...files } = completeProject;
    const manifest = '{"private":true,"dependencies":{"@sqve/stomme-style":1}}';
    const problems = yield* check(files, { 'package.json': manifest });

    expect(problems).toEqual([['package.json', 'package-pin']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject skips LICENSE for a private manifest with array dependencies', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...files } = completeProject;
    const manifest = '{"private":true,"dependencies":[]}';
    const problems = yield* check(files, { 'package.json': manifest });

    expect(problems).toEqual([['package.json', 'package-pin']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject requires LICENSE when only a nested manifest is private', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...files } = completeProject;
    const problems = yield* check({ ...files, 'packages/app/package.json': '{"private":true}' });

    expect(problems).toEqual([['LICENSE', 'required-part']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'false', text: '{"private":false}' },
  { name: 'the string true', text: '{"private":"true"}' },
])('checkProject requires LICENSE when private is $name', ({ text }) =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...files } = completeProject;
    const problems = yield* check({ ...files, 'package.json': text });

    expect(problems).toEqual([['LICENSE', 'required-part']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject requires LICENSE and reports a malformed private manifest', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...files } = completeProject;
    const problems = yield* check(files, { 'package.json': '{"private":true,' });

    expect(problems).toEqual([
      ['LICENSE', 'required-part'],
      ['package.json', 'package-pin'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject reports the problems of every check in one run', () =>
  Effect.gen(function* () {
    const { LICENSE: _removed, ...rest } = completeProject;

    const files = {
      ...rest,
      'stomme.toml': `${minimalConfigText}\n[roles]\ncli = "src/tool"\nserver = "src/cli"\n\n[modules.gone]\npath = "src/gone.ts"\n`,
      'src/tool/tool.ts': '',
      'docs/adr/0001-one.md': '# One\n',
      'LICENSE/keep': '',
      '.github/workflows/review.yml': movingCall,
    };

    const problems = yield* check(files, {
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
      ['stomme.toml', 'role-name'],
      ['stomme.toml', 'module-row-path'],
      ['.github/workflows/review.yml', 'workflow-pin'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject skips the problems a violation records and reports stale entries', () =>
  Effect.gen(function* () {
    const files = {
      ...completeProject,
      'stomme.toml': `${minimalConfigText}
[[violations]]
path = "stomme.toml"
rule = "module-row-path"
key = "a:src/a.ts"

[[violations]]
path = "stomme.toml"
rule = "folder-module-entry"
key = "b:src/b.ts"

[[violations]]
path = "other/stomme.toml"
rule = "module-row-path"
key = "c:src/c.ts"

[modules.a]
path = "src/a.ts"

[modules.b]
path = "src/b.ts"

[modules.c]
path = "src/c.ts"
`,
    };

    const release = yield* readRelease;

    const problems = yield* checkedAgainstItself(files, release);
    const identities = problems.map(({ path, rule, key }) => [path, rule, key]);

    expect(identities).toEqual([
      ['stomme.toml', 'module-row-path', 'b:src/b.ts'],
      ['stomme.toml', 'module-row-path', 'c:src/c.ts'],
      ['stomme.toml', 'violation-stale', undefined],
      ['stomme.toml', 'violation-stale', undefined],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject skips a file name problem recorded by its file name', () =>
  Effect.gen(function* () {
    const files = {
      ...completeProject,
      'stomme.toml': `${completeProject['stomme.toml']}
[[violations]]
path = "src/cli/cliRun.ts"
rule = "folder-noun-repeat"
key = "cliRun.ts"
`,
      'src/cli/cliRun.ts': '',
      'src/cli/cliStop.ts': '',
    };

    const problems = pathsAndRules(yield* checkedAgainstItself(files));

    expect(problems).toEqual([['src/cli/cliStop.ts', 'folder-noun-repeat']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject reads the ADRs in docs/adr and nowhere else', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'docs/decisions/README.md': adrIndex,
      'docs/decisions/0001-one.md': '# One\n',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkProject reports a project without a stomme.toml and still runs the other checks',
  () =>
    Effect.gen(function* () {
      const { 'stomme.toml': _removed, ...rest } = completeProject;

      const files = {
        ...rest,
        'docs/adr/0001-one.md': '# One\n',
        'package.json': unpinnedManifest,
        '.github/workflows/review.yml': movingCall,
      };

      const problems = yield* check(files);

      expect(problems).toEqual([
        ['stomme.toml', 'no-stomme'],
        ['package.json', 'package-pin'],
        ['docs/adr/0001-one.md', 'adr-heading'],
        ['.github/workflows/review.yml', 'workflow-pin'],
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject checks no role and no synced file of a broken stomme.toml', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'stomme.toml': `${minimalConfigText}version = "0.3.0"\n\n[roles]\nserver = "src/gone"\n`,
    });

    expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { field: 'a role path', config: '[roles]\ncli = "src/\\u0000cli"\n' },
  {
    field: 'an extra document path',
    config: '[exceptions]\nextra_docs = ["docs/\\u0000vision.md"]\n',
  },
  { field: 'a module path', config: '[modules.core]\npath = "src/\\u0000core"\n' },
  {
    field: 'a public path',
    config: '[modules.core]\npath = "src/core"\npublic = ["src/core/\\u0000models.ts"]\n',
  },
])('checkProject reports $field with a NUL byte alongside other findings', ({ config }) =>
  Effect.gen(function* () {
    const { LICENSE: _removed, ...rest } = completeProject;
    const files = { ...rest, 'stomme.toml': `${minimalConfigText}${config}` };
    const problems = yield* check(files);

    expect(problems).toEqual([
      ['stomme.toml', 'broken-installation'],
      ['LICENSE', 'required-part'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const recordedConfig = `${minimalConfigText}
[[violations]]
path = "stomme.toml"
rule = "module-row-path"
key = "a:src/a.ts"

[modules.a]
path = "src/a.ts"
`;

it.effect('checkProject reports a target that does not resolve once', () =>
  Effect.gen(function* () {
    const release = yield* readRelease;
    const root = yield* writeProject({ ...completeProject, 'stomme.toml': recordedConfig });

    yield* syncProject(root, release);
    yield* initRepository(root);
    yield* commitAll(root, 'local');

    const problems = yield* checkProject(
      root,
      release,
      targetBranch(undefined, undefined),
      undefined,
    );

    expect(pathsAndRules(problems)).toEqual([['refs/remotes/origin/main', 'weakened-test']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject compares nothing with a target in a project with no history', () =>
  Effect.gen(function* () {
    const release = yield* readRelease;

    const problems = yield* checkedProblems(
      { ...completeProject, 'stomme.toml': recordedConfig },
      {},
      release,
    );

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const comparisonMessage = 'cannot compare the working tree with `origin/main`';

const comparisonFailed = new LawComparisonFailed({ message: comparisonMessage });

const comparisonProblem: Problem = {
  rule: 'weakened-test',
  path: 'origin/main',
  message: comparisonMessage,
};

it('lawComparisonProblems reports a failed law comparison the test comparison did not', () => {
  expect(lawComparisonProblems([], 'origin/main', comparisonFailed)).toEqual([comparisonProblem]);
});

it('lawComparisonProblems reports nothing more when the test comparison reported the failure', () => {
  expect(lawComparisonProblems([comparisonProblem], 'origin/main', comparisonFailed)).toEqual([]);
});
