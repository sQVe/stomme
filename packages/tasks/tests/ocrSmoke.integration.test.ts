import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { gitText, isolatedGitEnvironment } from '../src/ocrSmoke/process.ts';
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
import { searchPath } from '../src/searchPath.ts';
import { writeExecutable } from './writeExecutable.ts';

interface Change {
  readonly path: string;
  readonly kind:
    | 'include-tests'
    | 'drop-exclude'
    | 'merge-system-rule'
    | 'catch-all'
    | 'narrow-glob'
    | 'missing';
}

interface StubRequest {
  readonly url: string;
  readonly authorization: string | undefined;
  readonly apiKeyHeader: string | undefined;
  readonly model: string;
  readonly includesFirstFile: boolean;
  readonly includesSecondFile: boolean;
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
        merge_system_rule: Schema.optional(Schema.Boolean),
      }),
    ),
    include: Schema.optional(Schema.Array(Schema.String)),
    exclude: Schema.optional(Schema.Array(Schema.String)),
  }),
);

const decodeRules = Schema.decodeUnknownSync(fileSchema);

const changeRules = (text: string, change: Exclude<Change['kind'], 'missing'>) => {
  const parsed = decodeRules(text);

  if (change === 'include-tests') {
    return JSON.stringify({ ...parsed, include: ['**/*.test.ts'] });
  }

  if (change === 'drop-exclude') {
    const { exclude: _exclude, ...withoutExclude } = parsed;

    return JSON.stringify(withoutExclude);
  }

  if (change === 'merge-system-rule') {
    const rules = parsed.rules.map((entry) => ({ ...entry, merge_system_rule: true }));

    return JSON.stringify({ ...parsed, rules });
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
    name: 'the repository includes test files',
    path: repositoryRules,
    kind: 'include-tests',
    findings: [nestedTestPath, colocatedTestPath],
    rule: 'admission',
  },
  {
    name: 'the repository exclude is missing',
    path: repositoryRules,
    kind: 'drop-exclude',
    findings: [fixturePath],
    rule: 'admission',
  },
  {
    name: 'the consumer includes test files',
    path: consumerRules,
    kind: 'include-tests',
    findings: [nestedTestPath, colocatedTestPath],
    rule: 'admission',
  },
  {
    name: 'the repository merges built-in system rules',
    path: repositoryRules,
    kind: 'merge-system-rule',
    findings: [sourcePath],
    rule: 'precedence',
  },
  {
    name: 'the repository uses a catch-all instead of the package glob',
    path: repositoryRules,
    kind: 'catch-all',
    findings: [sourcePath],
    rule: 'precedence',
  },
  {
    name: 'the repository narrows the package glob to one extension',
    path: repositoryRules,
    kind: 'narrow-glob',
    findings: [sourcePath],
    rule: 'precedence',
  },
  {
    name: 'the repository guide text is missing',
    path: repositoryText,
    kind: 'missing',
    findings: [sourcePath],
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
      expect(result.lines[0]).toContain(sourcePath);
      expect(result.lines[0]).toContain('rule-diagnostic');
      expect(result.calls).toMatch(new RegExp(`rules check .* ${sourcePath}\\n`));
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

const requestBodySchema = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.String,
    input: Schema.optional(Schema.Unknown),
    messages: Schema.optional(Schema.Unknown),
  }),
);

const decodeRequestBody = Schema.decodeUnknownSync(requestBodySchema);

const reviewOutputSchema = Schema.fromJsonString(
  Schema.Struct({
    status: Schema.String,
    session_id: Schema.String,
    manifest: Schema.Struct({
      coverage: Schema.Struct({
        completed: Schema.Array(Schema.Struct({ path: Schema.String })),
        reused: Schema.Array(Schema.Struct({ path: Schema.String })),
        failed: Schema.Array(Schema.Struct({ path: Schema.String, classification: Schema.String })),
      }),
    }),
  }),
);

const decodeReviewOutput = Schema.decodeUnknownSync(reviewOutputSchema);

const generateFixtureFile = (label: string, offset: number) =>
  `${Array.from(
    { length: 140 },
    (_, index) => `export const ${label}Value${index} = ${offset + index} + "${label.repeat(4)}";`,
  ).join('\n')}\n`;

const handleStubRequest = (
  request: IncomingMessage,
  response: ServerResponse,
  requests: StubRequest[],
) => {
  const chunks: Buffer[] = [];

  request.on('data', (chunk: Buffer) => {
    chunks.push(chunk);
  });

  request.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const parsed = decodeRequestBody(raw);
    const payload = JSON.stringify(parsed.input ?? parsed.messages ?? '');
    const includesFirstFile = payload.includes('<file path=\\"src/a.ts\\">');
    const includesSecondFile = payload.includes('<file path=\\"src/b.ts\\">');
    const url = request.url ?? '';

    const apiKeyHeader =
      typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined;

    requests.push({
      url,
      authorization: request.headers.authorization,
      apiKeyHeader,
      model: parsed.model,
      includesFirstFile,
      includesSecondFile,
    });

    if (url.startsWith('/v1/responses')) {
      if (includesSecondFile) {
        response.writeHead(402, { 'content-type': 'application/json' });

        response.end(
          JSON.stringify({
            error: { message: 'primary quota exceeded', type: 'insufficient_quota' },
          }),
        );

        return;
      }

      response.writeHead(200, { 'content-type': 'application/json' });

      response.end(
        JSON.stringify({
          id: 'resp_1',
          status: 'completed',
          output: [
            {
              type: 'function_call',
              id: 'fc_1',
              call_id: 'call_1',
              name: 'task_done',
              arguments: JSON.stringify({ summary: 'ok' }),
            },
          ],
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
      );

      return;
    }

    if (url.startsWith('/v1/messages')) {
      response.writeHead(200, { 'content-type': 'application/json' });

      response.end(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: parsed.model,
          content: [
            {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'task_done',
              input: { summary: 'ok' },
            },
          ],
          stop_reason: 'tool_use',
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
      );

      return;
    }

    response.writeHead(404);
    response.end();
  });
};

const startProviderStubServer = Effect.acquireRelease(
  Effect.callback<{
    readonly port: number;
    readonly requests: readonly StubRequest[];
    readonly server: ReturnType<typeof createServer>;
  }>((resume) => {
    const requests: StubRequest[] = [];

    const server = createServer((request, response) => {
      handleStubRequest(request, response, requests);
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;

      resume(Effect.succeed({ port, requests, server }));
    });
  }),
  ({ server }) =>
    Effect.callback<undefined>((resume) => {
      server.close(() => {
        resume(Effect.undefined);
      });
    }),
);

it.effect(
  'resumes a partial primary session on Anthropic fallback with pinned OCR and reuses completed files',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* searchPath;

      const home = yield* fileSystem.makeTempDirectoryScoped({
        prefix: 'stomme-ocr-fallback-home-',
      });

      const repo = yield* fileSystem.makeTempDirectoryScoped({
        prefix: 'stomme-ocr-fallback-repo-',
      });

      const { port, requests } = yield* startProviderStubServer;

      yield* fileSystem.makeDirectory(join(repo, 'src'), { recursive: true });
      yield* gitText(repo, ['init', '-q', '-b', 'main', '--template=']);
      yield* fileSystem.writeFileString(join(repo, 'src/a.ts'), generateFixtureFile('alpha', 0));
      yield* fileSystem.writeFileString(join(repo, 'src/b.ts'), generateFixtureFile('beta', 0));
      yield* gitText(repo, ['add', '-A']);
      yield* gitText(repo, ['commit', '-m', 'base']);

      const base = yield* gitText(repo, ['rev-parse', 'HEAD']);

      yield* fileSystem.writeFileString(join(repo, 'src/a.ts'), generateFixtureFile('alpha', 1000));
      yield* fileSystem.writeFileString(join(repo, 'src/b.ts'), generateFixtureFile('beta', 1000));
      yield* gitText(repo, ['add', '-A']);
      yield* gitText(repo, ['commit', '-m', 'head']);

      const head = yield* gitText(repo, ['rev-parse', 'HEAD']);
      const ocrBinary = join(repositoryRoot, binary);

      const invokeOcr = (
        commandArguments: readonly string[],
        extraEnvironment: Readonly<Record<string, string>> = {},
      ) =>
        runProcess(
          ChildProcess.make(ocrBinary, ['--color', 'never', ...commandArguments], {
            cwd: repo,
            env: {
              ...isolatedGitEnvironment,
              PATH: path,
              HOME: home,
              XDG_CONFIG_HOME: home,
              OCR_NO_UPDATE: '1',
              ...extraEnvironment,
            },
          }),
        );

      const primaryConfig = [
        ['config', 'set', 'llm.url', `http://127.0.0.1:${port}/v1`],
        ['config', 'set', 'llm.model', 'gpt-6.2-sol'],
        ['config', 'set', 'llm.use_anthropic', 'false'],
        ['config', 'set', 'llm.protocol', 'openai-responses'],
        ['config', 'set', 'llm.auth_header', ''],
        ['config', 'set', 'llm.auth_token_cmd', 'printf "%s" "$OCR_LLM_TOKEN"'],
      ];

      for (const argumentsList of primaryConfig) {
        const result = yield* invokeOcr(argumentsList);

        expect(result.exitCode, result.stderr).toBe(0);
      }

      const primaryRun = yield* invokeOcr(
        [
          'review',
          '--from',
          base,
          '--to',
          head,
          '--max-tokens',
          '10000',
          '--format',
          'json',
          '--audience',
          'agent',
        ],
        { OCR_LLM_TOKEN: 'openai-test-key' },
      );

      expect(primaryRun.exitCode, primaryRun.stderr).toBe(1);

      const primaryOutput = decodeReviewOutput(primaryRun.stdout);

      expect(primaryOutput.status).toBe('partial');

      expect(primaryOutput.manifest.coverage.completed.map((item) => item.path)).toEqual([
        'src/a.ts',
      ]);

      expect(primaryOutput.manifest.coverage.failed).toEqual([
        { path: 'src/b.ts', classification: 'provider' },
      ]);

      const fallbackConfig = [
        ['config', 'set', 'llm.url', `http://127.0.0.1:${port}`],
        ['config', 'set', 'llm.model', 'claude-sonnet-5-5'],
        ['config', 'set', 'llm.protocol', 'anthropic'],
        ['config', 'set', 'llm.auth_header', 'x-api-key'],
        ['config', 'set', 'llm.extra_body', '{}'],
      ];

      for (const argumentsList of fallbackConfig) {
        const result = yield* invokeOcr(argumentsList);

        expect(result.exitCode, result.stderr).toBe(0);
      }

      const fallbackRun = yield* invokeOcr(
        [
          'review',
          '--from',
          base,
          '--to',
          head,
          '--resume',
          primaryOutput.session_id,
          '--model',
          'claude-sonnet-5-5',
          '--max-tokens',
          '10000',
          '--format',
          'json',
          '--audience',
          'agent',
        ],
        { OCR_LLM_TOKEN: 'anthropic-test-key' },
      );

      expect(fallbackRun.exitCode, fallbackRun.stderr).toBe(0);

      const fallbackOutput = decodeReviewOutput(fallbackRun.stdout);

      expect(fallbackOutput.status).toBe('complete');

      expect(fallbackOutput.manifest.coverage.reused.map((item) => item.path)).toEqual([
        'src/a.ts',
      ]);

      expect(fallbackOutput.manifest.coverage.completed.map((item) => item.path)).toEqual([
        'src/b.ts',
      ]);

      expect(fallbackOutput.manifest.coverage.failed).toEqual([]);

      const primaryRequests = requests.filter((request) => request.url.startsWith('/v1/responses'));
      const fallbackRequests = requests.filter((request) => request.url.startsWith('/v1/messages'));

      expect(primaryRequests.length).toBeGreaterThanOrEqual(2);
      expect(fallbackRequests.length).toBeGreaterThanOrEqual(1);

      for (const request of primaryRequests) {
        expect(request.authorization).toBe('Bearer openai-test-key');
        expect(request.apiKeyHeader).toBeUndefined();
        expect(request.model).toBe('gpt-6.2-sol');
      }

      for (const request of fallbackRequests) {
        expect(request.authorization).toBeUndefined();
        expect(request.apiKeyHeader).toBe('anthropic-test-key');
        expect(request.model).toBe('claude-sonnet-5-5');
        expect(request.includesFirstFile).toBe(false);
        expect(request.includesSecondFile).toBe(true);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
