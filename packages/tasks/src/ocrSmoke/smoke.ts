import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import type { CommandResult } from '../../../cli/src/command.ts';
import { processOutputSchema } from '../runProcess.ts';
import { checkAdmission, checkPrecedence } from './assertions.ts';
import type { Admission, SmokeFinding } from './assertions.ts';
import { runOcr } from './process.ts';
import type { OcrInstallation } from './process.ts';
import {
  buildReviewRange,
  colocatedTestPath,
  fixturePath,
  nestedTestPath,
  sourcePath,
} from './repository.ts';
import type { ReviewRange } from './repository.ts';

interface SmokeCase {
  readonly name: string;
  readonly ruleFile: string;
  readonly admission: readonly Admission[];
  readonly precedence: Readonly<Record<string, string>>;
}

const packagePath = 'package.json';
const binaryPath = 'node_modules/.bin/ocr';

const manifestSchema = Schema.fromJsonString(
  Schema.Struct({
    devDependencies: Schema.Struct({ '@alibaba-group/open-code-review': Schema.String }),
  }),
);

const previewSchema = Schema.fromJsonString(
  Schema.Struct({
    files: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        will_review: Schema.Boolean,
        exclude_reason: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  }),
);

class InvalidOutput extends Schema.TaggedError<InvalidOutput, { readonly brand: unique symbol }>()(
  'InvalidOutput',
  {
    command: Schema.String,
    expected: Schema.String,
    output: processOutputSchema,
  },
) {}

class InvalidPin extends Schema.TaggedError<InvalidPin, { readonly brand: unique symbol }>()(
  'InvalidPin',
  { path: Schema.String },
) {}

class VersionMismatch extends Schema.TaggedError<
  VersionMismatch,
  { readonly brand: unique symbol }
>()('VersionMismatch', {
  pinned: Schema.String,
  installed: Schema.String,
}) {}

const checkVersion = Effect.fn('checkVersion')(function* (installation: OcrInstallation) {
  const fileSystem = yield* FileSystem.FileSystem;
  const text = yield* fileSystem.readFileString(join(installation.root, packagePath));

  const manifest = yield* Schema.decodeEffect(manifestSchema)(text).pipe(
    Effect.mapError(() => new InvalidPin({ path: packagePath })),
  );

  const pinned = manifest.devDependencies['@alibaba-group/open-code-review'];
  const output = yield* runOcr(installation, ['--version']);

  const firstLine = output.stdout.split(/\r?\n/, 1)[0] ?? '';
  const installed = /(?:^|\s)v(\d\S*)(?=\s|$)/.exec(firstLine)?.[1];

  if (installed === undefined) {
    return yield* new InvalidOutput({ command: 'ocr --version', expected: 'a version', output });
  }

  if (installed !== pinned) {
    return yield* new VersionMismatch({ pinned, installed });
  }

  return undefined;
});

const inspectRule = Effect.fn('inspectRule')(function* (
  installation: OcrInstallation,
  folder: string,
  rule: string,
  path: string,
) {
  const output = yield* runOcr(installation, [
    'rules',
    'check',
    '--repo',
    folder,
    '--rule',
    rule,
    path,
  ]);

  const source = /^Source: (.+)$/m.exec(output.stdout)?.[1]?.trim();
  const pattern = /^Pattern: (.+)$/m.exec(output.stdout)?.[1]?.trim();

  if (source === undefined || pattern === undefined) {
    return yield* new InvalidOutput({
      command: `ocr rules check ${path}`,
      expected: 'Source and Pattern fields',
      output,
    });
  }

  const hasStommeText = output.stdout.includes("Apply stomme's coding guides below.");
  const mergesSystemRule = output.stdout.includes('## System-Specific Rules');

  return { source, pattern, hasStommeText, mergesSystemRule };
});

const preview = Effect.fn('preview')(function* (
  installation: OcrInstallation,
  range: ReviewRange,
  rule: string,
) {
  const output = yield* runOcr(installation, [
    'review',
    '--repo',
    range.folder,
    '--rule',
    rule,
    '--from',
    range.base,
    '--to',
    range.head,
    '--preview',
    '--format',
    'json',
  ]);

  return yield* Schema.decodeEffect(previewSchema)(output.stdout).pipe(
    Effect.mapError(
      () =>
        new InvalidOutput({
          command: 'ocr review --preview',
          expected: 'a JSON preview with files',
          output,
        }),
    ),
  );
});

const typeScriptPattern = '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}';
const packagePattern = `packages/${typeScriptPattern}`;

const cases: readonly SmokeCase[] = [
  {
    name: 'repository',
    ruleFile: 'docs/stomme/ocr-rules.json',
    admission: [
      { path: sourcePath, state: 'reviewed' },
      { path: nestedTestPath, state: 'default_path' },
      { path: colocatedTestPath, state: 'default_path' },
      { path: fixturePath, state: 'user_exclude' },
    ],
    precedence: { [sourcePath]: packagePattern },
  },
  {
    name: 'TypeScript consumer',
    ruleFile: 'packages/tasks/tests/fixtures/ocr-smoke/typescript.json',
    admission: [
      { path: sourcePath, state: 'reviewed' },
      { path: nestedTestPath, state: 'default_path' },
      { path: colocatedTestPath, state: 'default_path' },
    ],
    precedence: { [sourcePath]: typeScriptPattern },
  },
];

const runCase = Effect.fn('runCase')(function* (
  installation: OcrInstallation,
  range: ReviewRange,
  smokeCase: SmokeCase,
) {
  const ruleFile = join(installation.root, smokeCase.ruleFile);
  const { files } = yield* preview(installation, range, ruleFile);
  const findings: SmokeFinding[] = [];

  for (const expected of smokeCase.admission) {
    const finding = checkAdmission(files, expected);

    if (finding !== undefined) {
      findings.push(finding);
    }
  }

  for (const [path, expected] of Object.entries(smokeCase.precedence)) {
    const checked = yield* inspectRule(installation, range.folder, ruleFile, path);
    const finding = checkPrecedence(path, checked, expected);

    if (finding !== undefined) {
      findings.push(finding);
    }
  }

  return findings;
});

const smokeRules: readonly SmokeFinding['rule'][] = ['admission', 'precedence'];

const report = (name: string, findings: readonly SmokeFinding[]) =>
  smokeRules.flatMap((rule) => {
    const failures = findings.filter((finding) => finding.rule === rule);

    if (failures.length === 0) {
      return [`ocr-smoke: ${name}: ${rule} passed`];
    }

    return failures.map(({ path, reason }) => `ocr-smoke: ${name}: ${path}: ${reason} [${rule}]`);
  });

const check = Effect.fn('check')(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'stomme-ocr-smoke-home-' });
  const installation = { binary: join(root, binaryPath), root, home };

  yield* checkVersion(installation);

  const range = yield* buildReviewRange();

  const lines: string[] = [];
  let failed = false;

  for (const smokeCase of cases) {
    const findings = yield* runCase(installation, range, smokeCase);

    failed ||= findings.length > 0;
    lines.push(...report(smokeCase.name, findings));
  }

  return { exitCode: failed ? 1 : 0, lines };
});

const failed = (reason: string): CommandResult => ({
  exitCode: 1,
  lines: [`ocr-smoke: ${reason}`],
});

export const runOcrSmoke = (
  root: string,
): Effect.Effect<CommandResult, never, FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope> =>
  check(root).pipe(
    Effect.catchTags({
      CommandFailed: ({ program, arguments: commandArguments, output }) =>
        Effect.succeed(
          failed(
            `${program} ${commandArguments.join(' ')} exited ${output.exitCode}:\n${output.stderr}`,
          ),
        ),
      InvalidOutput: ({ command, expected, output }) =>
        Effect.succeed(
          failed(
            `${command} did not print ${expected}:\nstdout:\n${output.stdout}\nstderr:\n${output.stderr}`,
          ),
        ),
      InvalidPin: ({ path }) =>
        Effect.succeed(failed(`${path} must pin @alibaba-group/open-code-review`)),
      VersionMismatch: ({ pinned, installed }) =>
        Effect.succeed(
          failed(
            `${binaryPath} is version ${installed}, but ${packagePath} pins ${pinned}. Run pnpm install --frozen-lockfile.`,
          ),
        ),
      PlatformError: (error) => Effect.succeed(failed(error.message)),
    }),
  );
