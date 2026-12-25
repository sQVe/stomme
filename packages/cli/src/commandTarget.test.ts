import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { ConfigProvider, Effect, FileSystem, Layer } from 'effect';

import { completeProject, minimalConfigText } from '../tests/completeProject.ts';
import { commitAll, git, initRepository } from '../tests/gitRepository.ts';
import { writeProject } from '../tests/writeProject.ts';
import { runCommand } from './command.ts';
import { directoryEntriesLayer } from './init/directoryEntries.ts';

const services = Layer.merge(NodeServices.layer, directoryEntriesLayer);

const recordedConfig = `${minimalConfigText}
[[violations]]
path = "stomme.toml"
rule = "module-row-path"
key = "a:src/a.ts"

[modules.a]
path = "src/a.ts"
`;

// A synced project in a repository whose only commit records no violation, with a recorded
// violation in the working tree.
const growingRepository = Effect.fn('growingRepository')(function* () {
  const root = yield* writeProject(completeProject);

  yield* runCommand(['sync'], root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/release', commit]);
  yield* git(root, ['update-ref', 'refs/tags/target', commit]);

  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.writeFileString(join(root, 'stomme.toml'), recordedConfig);

  return root;
});

const growthLines = (lines: readonly string[]) =>
  lines.filter((line) => line.endsWith('[violation-growth]'));

it.effect('runCommand check --base compares the recorded violations with that revision', () =>
  Effect.gen(function* () {
    const root = yield* growingRepository();
    const result = yield* runCommand(['check', '--base', 'target'], root);

    expect(growthLines(result.lines)).toEqual([
      'stomme: stomme.toml: records rule `module-row-path` at `stomme.toml` with key `a:src/a.ts`, which `target` does not record; fix the break instead of recording it [violation-growth]',
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check compares with the branch that GITHUB_BASE_REF names', () =>
  Effect.gen(function* () {
    const root = yield* growingRepository();
    const variables = ConfigProvider.fromEnvRecord({ GITHUB_BASE_REF: 'release' });
    const check = runCommand(['check'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(growthLines(result.lines)).toEqual([
      'stomme: stomme.toml: records rule `module-row-path` at `stomme.toml` with key `a:src/a.ts`, which `refs/remotes/origin/release` does not record; fix the break instead of recording it [violation-growth]',
    ]);
  }).pipe(Effect.provide(services)),
);

// A synced project whose working tree deletes a test case, skips another and adds a suppression,
// against a target branch at the reference.
const deletingRepository = Effect.fn('deletingRepository')(function* (
  reference = 'refs/remotes/origin/main',
) {
  const fileSystem = yield* FileSystem.FileSystem;

  const root = yield* writeProject({
    ...completeProject,
    'src/a.ts': '',
    'src/b.ts': '',
    'src/a.test.ts': "it('gone', f);\n",
    'src/b.test.ts': "it('kept', f);\n",
    'src/c.ts': 'export const c = 1;\n',
  });

  yield* runCommand(['sync'], root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', reference, commit]);
  yield* fileSystem.writeFileString(join(root, 'src/a.test.ts'), '');
  yield* fileSystem.writeFileString(join(root, 'src/b.test.ts'), "it.skip('kept', f);\n");
  yield* fileSystem.writeFileString(join(root, 'src/c.ts'), '// @ts-ignore\nexport const c = 1;\n');

  return root;
});

const markerLines = [
  'stomme: src/b.test.ts:1: adds the test skip `it.skip(`; keep the test running [weakened-test]',
  'stomme: src/c.ts:1: adds the suppression `// @ts-ignore`; fix the finding instead of hiding it [weakened-test]',
];

const weakenedLines = (lines: readonly string[]) =>
  lines.filter((line) => line.endsWith('[weakened-test]'));

const checkDeletion = Effect.fn('checkDeletion')(function* (environment: Record<string, string>) {
  const root = yield* deletingRepository();

  yield* git(root, ['restore', 'src/b.test.ts', 'src/c.ts']);
  yield* git(root, ['add', 'src/a.test.ts']);

  const variables = ConfigProvider.fromEnvRecord(environment);
  const check = runCommand(['check'], root);

  return yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);
});

const unreadableLine =
  'stomme: notice: cannot read the pull request event in `GITHUB_EVENT_PATH`, so no label approves a change';

const deletionLine =
  'src/a.test.ts: deletes the test case `gone` declared on line 1 where the change forked from `refs/remotes/origin/main`; keep the case, or label the pull request `stomme:deleted-tests` when its behavior is gone [weakened-test]';

it.effect('runCommand check allows a staged deletion locally with a notice', () =>
  Effect.gen(function* () {
    expect(yield* checkDeletion({})).toEqual({
      exitCode: 0,
      lines: [`stomme: notice: ${deletionLine}`],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check requires the deletion label in a pull request', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({ 'event.json': '{"pull_request":{"labels":[]}}' });

    const result = yield* checkDeletion({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
    });

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${deletionLine}`] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check passes a deletion with the pull request label', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({
      'event.json': '{"pull_request":{"labels":[{"name":"stomme:deleted-tests"}]}}',
    });

    const result = yield* checkDeletion({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
    });

    expect(result).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check fails on a deletion when the pull request payload is malformed', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({ 'event.json': '{' });

    const result = yield* checkDeletion({
      GITHUB_EVENT_NAME: 'pull_request_target',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
    });

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${deletionLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

const checkWithEvent = Effect.fn('checkWithEvent')(function* (labels: readonly string[]) {
  const root = yield* deletingRepository();
  const names = labels.map((name) => ({ name }));
  const event = JSON.stringify({ pull_request: { labels: names } });
  const eventFolder = yield* writeProject({ 'event.json': event });

  const variables = ConfigProvider.fromEnvRecord({
    GITHUB_EVENT_PATH: join(eventFolder, 'event.json'),
  });

  const check = runCommand(['check'], root);
  const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

  return weakenedLines(result.lines);
});

it.effect('runCommand check reports a deleted test case in a pull request without the label', () =>
  Effect.gen(function* () {
    expect(yield* checkWithEvent(['bug'])).toEqual([...markerLines, `stomme: ${deletionLine}`]);
  }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand check accepts a deleted test case but no skip or suppression with the label',
  () =>
    Effect.gen(function* () {
      expect(yield* checkWithEvent(['stomme:deleted-tests'])).toEqual(markerLines);
    }).pipe(Effect.provide(services)),
);

it.effect('runCommand check --base compares the test cases with that revision', () =>
  Effect.gen(function* () {
    const root = yield* deletingRepository('refs/tags/target');
    const variables = ConfigProvider.fromEnvRecord({});
    const check = runCommand(['check', '--base', 'target'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(result.exitCode).toBe(1);

    expect(weakenedLines(result.lines)).toEqual([
      ...markerLines,
      'stomme: notice: src/a.test.ts: deletes the test case `gone` declared on line 1 where the change forked from `target`; keep the case, or label the pull request `stomme:deleted-tests` when its behavior is gone [weakened-test]',
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check reports a deleted test case when the event file is missing', () =>
  Effect.gen(function* () {
    const root = yield* deletingRepository();

    const variables = ConfigProvider.fromEnvRecord({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(root, 'missing.json'),
    });

    const check = runCommand(['check'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(weakenedLines(result.lines)).toEqual([...markerLines, `stomme: ${deletionLine}`]);
  }).pipe(Effect.provide(services)),
);

// A synced project whose staged change edits a law, against a target branch.
const lawRepository = Effect.fn('lawRepository')(function* () {
  const fileSystem = yield* FileSystem.FileSystem;

  const root = yield* writeProject({
    ...completeProject,
    'verification/README.md': '# Verification\n',
    'verification/laws/keep-files.md': 'Never delete user files.\n',
  });

  yield* runCommand(['sync'], root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

  yield* fileSystem.writeFileString(
    join(root, 'verification/laws/keep-files.md'),
    'Sometimes delete user files.\n',
  );

  yield* git(root, ['add', '--all']);

  return root;
});

const lawLine =
  'verification/laws/keep-files.md: changes a law where the change forked from `refs/remotes/origin/main`; get approval from the owner first, then label the pull request `stomme:law-change` [law-change]';

const checkLaw = Effect.fn('checkLaw')(function* (labels: readonly string[] | undefined) {
  const root = yield* lawRepository();

  const eventFolder = yield* writeProject({
    'event.json': JSON.stringify({
      pull_request: { labels: (labels ?? []).map((name) => ({ name })) },
    }),
  });

  const environment =
    labels === undefined ? {} : { GITHUB_EVENT_PATH: join(eventFolder, 'event.json') };

  const variables = ConfigProvider.fromEnvRecord(environment);

  const check = runCommand(['check'], root);
  const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

  return {
    exitCode: result.exitCode,
    lines: result.lines.filter((line) => line.endsWith('[law-change]')),
  };
});

it.effect('runCommand check fails on a law change in a pull request without the label', () =>
  Effect.gen(function* () {
    expect(yield* checkLaw(['stomme:deleted-tests'])).toEqual({
      exitCode: 1,
      lines: [`stomme: ${lawLine}`],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check accepts a law change in a pull request with the label', () =>
  Effect.gen(function* () {
    expect(yield* checkLaw(['stomme:law-change'])).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check reports a law change outside a pull request as a notice', () =>
  Effect.gen(function* () {
    expect(yield* checkLaw(undefined)).toEqual({
      exitCode: 0,
      lines: [`stomme: notice: ${lawLine}`],
    });
  }).pipe(Effect.provide(services)),
);

const checkLawInRun = Effect.fn('checkLawInRun')(function* (
  environment: (root: string) => Readonly<Record<string, string>>,
) {
  const root = yield* lawRepository();
  const variables = ConfigProvider.fromEnvRecord(environment(root));
  const check = runCommand(['check'], root);

  return yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);
});

it.effect('runCommand check fails on a law change in a pull request run with no event file', () =>
  Effect.gen(function* () {
    const result = yield* checkLawInRun((root) => ({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(root, 'missing.json'),
    }));

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${lawLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check fails on a law change in a pull request run with no event path', () =>
  Effect.gen(function* () {
    const result = yield* checkLawInRun(() => ({ GITHUB_EVENT_NAME: 'pull_request' }));

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${lawLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand check reports a law change as a notice when only GITHUB_BASE_REF is set',
  () =>
    Effect.gen(function* () {
      const result = yield* checkLawInRun(() => ({ GITHUB_BASE_REF: 'main' }));

      expect(result).toEqual({ exitCode: 0, lines: [`stomme: notice: ${lawLine}`] });
    }).pipe(Effect.provide(services)),
);

it.effect('runCommand check fails on a law change in a pull request event with bad labels', () =>
  Effect.gen(function* () {
    const eventFolder = yield* writeProject({
      'event.json': JSON.stringify({ pull_request: { labels: ['stomme:law-change'] } }),
    });

    const result = yield* checkLawInRun(() => ({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(eventFolder, 'event.json'),
    }));

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${lawLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

// Git resolves the merge base from commit objects alone, so a target whose root tree is missing
// still resolves, but no diff against it can run.
it.effect('runCommand check fails outside a pull request when git cannot list law changes', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* lawRepository();
    const tree = yield* git(root, ['rev-parse', 'refs/remotes/origin/main^{tree}']);

    yield* fileSystem.remove(join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)));

    const variables = ConfigProvider.fromEnvRecord({});
    const check = runCommand(['check'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(result).toEqual({
      exitCode: 1,
      lines: [
        'stomme: refs/remotes/origin/main: cannot compare the working tree with `refs/remotes/origin/main` [weakened-test]',
      ],
    });
  }).pipe(Effect.provide(services)),
);
