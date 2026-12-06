import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { gitText } from '../src/ocrSmoke/process.ts';
import {
  buildReviewRange,
  colocatedTestPath,
  fixturePath,
  nestedTestPath,
  sourcePath,
} from '../src/ocrSmoke/repository.ts';
import { runOcrSmoke } from '../src/ocrSmoke/smoke.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import { runProcess } from '../src/runProcess.ts';
import { writeExecutable } from './writeExecutable.ts';

interface Change {
  readonly path: string;
  readonly kind: 'admission' | 'catch-all' | 'narrow-glob' | 'missing';
}

it.effect(
  'accepts the checked-in repository and TypeScript consumer rules with pinned OCR',
  () =>
    Effect.gen(function* () {
      const result = yield* runOcrSmoke(repositoryRoot);

      expect(result.exitCode, result.lines.join('\n')).toBe(0);
      expect(result.lines).toHaveLength(4);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const repositoryRules = 'docs/stomme/ocr-rules.json';
const repositoryText = 'docs/stomme/ocr-rules/packages.md';
const consumerRules = 'packages/tasks/tests/fixtures/ocr-smoke/typescript.json';
const consumerText = 'packages/tasks/tests/fixtures/ocr-smoke/typescript.md';
const binary = 'node_modules/.bin/ocr';

const fileSchema = Schema.fromJsonString(
  Schema.Struct({
    rules: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        rule: Schema.String,
        merge_system_rule: Schema.Boolean,
      }),
    ),
    include: Schema.optional(Schema.Array(Schema.String)),
    exclude: Schema.optional(Schema.Array(Schema.String)),
  }),
);

const decodeRules = Schema.decodeUnknownSync(fileSchema);

const changeRules = (text: string, change: Exclude<Change['kind'], 'missing'>) => {
  const { include: _include, ...rules } = decodeRules(text);

  if (change === 'admission') {
    return JSON.stringify(rules);
  }

  const replacement = change === 'catch-all' ? '**/*' : 'packages/**/*.ts';

  return text.replace('packages/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}', replacement);
};

const smokeWithRules = Effect.fn('smokeWithRules')(function* (change: Change) {
  const fileSystem = yield* FileSystem.FileSystem;

  const originals = [repositoryRules, repositoryText, consumerRules, consumerText, 'package.json'];

  const files: Record<string, string> = {};

  for (const relative of originals) {
    if (relative === change.path && change.kind === 'missing') {
      continue;
    }

    const text = yield* fileSystem.readFileString(join(repositoryRoot, relative));

    files[relative] =
      relative === change.path && change.kind !== 'missing' ? changeRules(text, change.kind) : text;
  }

  const root = yield* writeProject(files);
  yield* fileSystem.makeDirectory(join(root, 'node_modules/.bin'), { recursive: true });
  yield* fileSystem.symlink(join(repositoryRoot, binary), join(root, binary));

  return yield* runOcrSmoke(root);
});

it.effect.each([
  {
    name: 'the repository include is missing',
    path: repositoryRules,
    kind: 'admission',
    findings: [nestedTestPath, colocatedTestPath],
    rule: 'admission',
  },
  {
    name: 'the consumer include is missing',
    path: consumerRules,
    kind: 'admission',
    findings: [nestedTestPath],
    rule: 'admission',
  },
  {
    name: 'the repository uses a catch-all instead of the package glob',
    path: repositoryRules,
    kind: 'catch-all',
    findings: [nestedTestPath, colocatedTestPath],
    rule: 'precedence',
  },
  {
    name: 'the repository narrows the package glob to one extension',
    path: repositoryRules,
    kind: 'narrow-glob',
    findings: [nestedTestPath, colocatedTestPath],
    rule: 'precedence',
  },
  {
    name: 'the repository guide text is missing',
    path: repositoryText,
    kind: 'missing',
    findings: [nestedTestPath, colocatedTestPath],
    rule: 'precedence',
  },
] as const)(
  'reports the affected rules and paths when $name',
  ({ path, kind, findings, rule }) =>
    Effect.gen(function* () {
      const result = yield* smokeWithRules({ path, kind });
      const errors = result.lines.filter((line) => /\[(?:precedence|admission)\]$/.test(line));

      expect(result.exitCode, result.lines.join('\n')).toBe(1);
      expect(errors).toHaveLength(findings.length);

      for (const [index, findingPath] of findings.entries()) {
        expect(errors[index]).toContain(`${findingPath}:`);
        expect(errors[index]).toContain(`[${rule}]`);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const packageName = '@alibaba-group/open-code-review';

const probe = Effect.fn('probe')(function* (body: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const manifest = JSON.stringify({ devDependencies: { [packageName]: '1.2.3' } });
  const script = ['#!/bin/sh', 'printf "%s\\n" "$*" >> calls', body].join('\n');
  const root = yield* writeProject({ 'package.json': manifest });
  yield* writeExecutable(join(root, binary), script);

  const result = yield* runOcrSmoke(root);
  const calls = yield* fileSystem.readFileString(join(root, 'calls'));

  return { ...result, calls };
});

it.effect(
  'rejects a different installed version before running the OCR checks',
  () =>
    Effect.gen(function* () {
      const result = yield* probe("printf '%s\\n' 'open-code-review v1.2.4'");

      expect(result.exitCode).toBe(1);
      expect(result.lines[0]).toContain(binary);
      expect(result.lines[0]).toContain('1.2.3');
      expect(result.lines[0]).toContain('1.2.4');
      expect(result.calls).toBe('--color never --version\n');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'retains stdout and stderr when OCR version output is unrecognized',
  () =>
    Effect.gen(function* () {
      const result = yield* probe('echo version-output; echo version-diagnostic >&2');

      expect(result.exitCode).toBe(1);
      expect(result.lines[0]).toContain('version-output');
      expect(result.lines[0]).toContain('version-diagnostic');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const simulateOcr = (preview: string, check = '') => `
case "$3" in
  --version) echo 'ocr v1.2.3 v7.7.7' ;;
  review) printf '%s\\n' '${preview}'; echo preview-diagnostic >&2 ;;
  rules) printf '%s\\n' '${check}'; echo rule-diagnostic >&2 ;;
esac
`;

it.effect.each(['not json', '{}', '{"files":[{"path":"src/add.ts"}]}'])(
  'rejects an invalid preview %j and preserves its stderr',
  (preview) =>
    Effect.gen(function* () {
      const result = yield* probe(simulateOcr(preview));

      expect(result.exitCode).toBe(1);
      expect(result.lines[0]).toContain('ocr review --preview');
      expect(result.lines[0]).toContain('preview-diagnostic');
      expect(result.calls).toContain('--preview --format json');
      expect(result.calls).not.toContain('rules check');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'rejects a rule check with no pattern and preserves its stderr',
  () =>
    Effect.gen(function* () {
      const result = yield* probe(simulateOcr('{"files":[]}', 'Source: Custom (--rule)'));

      expect(result.exitCode).toBe(1);
      expect(result.lines[0]).toContain(nestedTestPath);
      expect(result.lines[0]).toContain('rule-diagnostic');
      expect(result.calls).toMatch(new RegExp(`rules check .* ${nestedTestPath}\\n`));
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'sets a temporary home and disables OCR updates and Git configuration',
  () =>
    Effect.gen(function* () {
      const result = yield* probe(`
printf '%s\\n' "$HOME" "$XDG_CONFIG_HOME" "$OCR_NO_UPDATE" "$GIT_CONFIG_GLOBAL" "$GIT_CONFIG_NOSYSTEM" >> calls
echo invalid-version
`);

      const [command, home, configurationHome, updates, gitGlobal, gitSystem] = result.calls
        .trimEnd()
        .split('\n');

      expect(result.exitCode).toBe(1);
      expect(command).toBe('--color never --version');
      expect(home).toContain('stomme-ocr-smoke-home-');
      expect(configurationHome).toBe(home);
      expect(updates).toBe('1');
      expect(gitGlobal).toBe('/dev/null');
      expect(gitSystem).toBe('1');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stages the TypeScript files in the smoke review range',
  () =>
    Effect.gen(function* () {
      const range = yield* buildReviewRange();
      const diff = yield* gitText(range.folder, ['diff', '--name-only', range.base, range.head]);

      const paths = diff.split('\n');

      expect(paths).toEqual([fixturePath, colocatedTestPath, sourcePath, nestedTestPath]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'runs the smoke task with repository-local Git variables inherited from the caller',
  () =>
    Effect.gen(function* () {
      const scratch = yield* writeProject({});
      const entryPoint = join(repositoryRoot, 'packages/tasks/src/main.ts');

      const command = ChildProcess.make(process.execPath, [entryPoint, 'ocr-smoke'], {
        cwd: scratch,
        extendEnv: true,
        env: {
          GIT_DIR: join(scratch, 'missing-git-directory'),
          GIT_INDEX_FILE: join(scratch, 'missing-index'),
          GIT_WORK_TREE: join(scratch, 'missing-work-tree'),
        },
      });

      const result = yield* runProcess(command);

      expect(result.exitCode, result.stderr).toBe(0);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
