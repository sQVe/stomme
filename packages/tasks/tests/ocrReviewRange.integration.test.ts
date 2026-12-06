import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { githubOutputs, readOutput, runShell, shellScript } from './ocrReviewRunner.ts';

const history = `
git init -q --template=
git config user.name Tester
git config user.email test@example.com
git commit -qm base --allow-empty
export MERGE_BASE=$(git rev-parse HEAD)
export BASE_REF=main
git update-ref refs/remotes/origin/main "$MERGE_BASE"
git commit -qm parent --allow-empty
parent=$(git rev-parse HEAD)
git commit -qm target --allow-empty
target=$(git rev-parse HEAD)
git commit -qm head --allow-empty
export HEAD_SHA=$(git rev-parse HEAD)
git checkout -q --detach "$MERGE_BASE"
git commit -qm other --allow-empty
other=$(git rev-parse HEAD)
`;

const updateBase = `
git checkout -q --detach "$HEAD_SHA"
git merge -q --no-ff -m sync "$other"
git update-ref refs/remotes/origin/main "$other"
export HEAD_SHA=$(git rev-parse HEAD)
`;

const select = Effect.fn('select')(function* (request: string) {
  const script = yield* shellScript('Select the targeted range');
  const root = yield* writeProject({});

  const body = [
    history,
    request,
    'export TARGET_FROM TARGET_TO',
    'printf "%s\\n" "$expected_from" "$TARGET_TO" > expected',
    script.body,
  ].join('\n');

  const result = yield* runShell(root, { ...script, body }, { GITHUB_ENV: 'environment' });
  const expected = yield* readOutput(root, 'expected');
  const environment = yield* readOutput(root, 'environment');

  return { ...result, environment, expected: expected?.trimEnd().split('\n') };
});

it.effect.each([
  {
    name: 'the parent of a single commit',
    request: 'TARGET_TO="$target"; expected_from="$parent"',
  },
  {
    name: 'the start of an explicit range',
    request: 'TARGET_FROM="$MERGE_BASE"; TARGET_TO="$target"; expected_from="$MERGE_BASE"',
  },
  {
    name: 'the original parent of a commit from before a base merge',
    request: `${updateBase}\nTARGET_TO="$target"; expected_from="$parent"`,
  },
  {
    name: 'the first parent of a base merge reviewed as a single commit',
    request: `expected_from="$HEAD_SHA"\n${updateBase}\nTARGET_TO="$HEAD_SHA"`,
  },
])(
  'selects $name',
  ({ request }) =>
    Effect.gen(function* () {
      const result = yield* select(request);
      const values = githubOutputs(result.environment ?? '');
      const range = [values.get('REVIEW_FROM'), values.get('REVIEW_TO')];

      expect(result.exitCode, result.stderr).toBe(0);
      expect(range).toEqual(result.expected);
      expect(range.every((commit) => /^[0-9a-f]{40}$/.test(commit ?? ''))).toBe(true);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'a commit outside the pull request', request: 'TARGET_TO="$other"' },
  {
    name: 'an annotated tag object',
    request:
      'git tag -a -m annotated annotated "$target"\nTARGET_TO=$(git rev-parse annotated)\nTARGET_FROM="$MERGE_BASE"',
  },
  {
    name: 'a commit without a parent',
    request: `
tree=$(git rev-parse "$MERGE_BASE^{tree}")
root=$(git commit-tree "$tree" -m root)
export HEAD_SHA=$(git commit-tree "$tree" -p "$HEAD_SHA" -p "$root" -m merge)
TARGET_TO="$root"
`,
  },
])(
  'rejects $name without selecting any range',
  ({ request }) =>
    Effect.gen(function* () {
      const result = yield* select(request);

      expect(result.exitCode, result.stderr).toBe(1);
      expect(result.stdout).toMatch(/^::error::/);
      expect(result.environment).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'rejects multiple merge bases without checking ancestry after the lookup',
  () =>
    Effect.gen(function* () {
      const result = yield* select(`
tree=$(git rev-parse "$MERGE_BASE^{tree}")
feature_merge=$(git commit-tree "$tree" -p "$parent" -p "$other" -m feature)
base_merge=$(git commit-tree "$tree" -p "$other" -p "$parent" -m upstream)
git update-ref refs/remotes/origin/main "$base_merge"
export HEAD_SHA="$feature_merge"
TARGET_TO="$feature_merge"
TARGET_FROM=$(git merge-base "$base_merge" "$feature_merge")
export GIT_TRACE=1
`);

      const mergeBaseCalls: readonly string[] =
        result.stderr.match(/git merge-base --(?:is-ancestor|all)\b/g) ?? [];

      const mergeBaseLookup = mergeBaseCalls.indexOf('git merge-base --all');
      const laterCalls = mergeBaseCalls.slice(mergeBaseLookup + 1);

      expect(result.exitCode, result.stderr).toBe(1);
      expect(result.stdout).toMatch(/^::error::/);
      expect(result.environment).toBeUndefined();

      expect(mergeBaseLookup).toBeGreaterThanOrEqual(0);
      expect(laterCalls).not.toContain('git merge-base --is-ancestor');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
