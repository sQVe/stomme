import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { githubOutputs, readOutput, runShell, shellScript } from './ocrReviewRunner.ts';
import { writeExecutable } from './writeExecutable.ts';

const fallbackDefaults = {
  OCR_LLM_URL: 'https://api.openai.com/v1',
  OCR_LLM_MODEL: 'gpt-6.2-sol',
  OCR_LLM_PROTOCOL: 'openai-responses',
  OCR_LLM_AUTH_HEADER: '',
  OCR_EXTRA_BODY: '',
  OCR_FALLBACK_LLM_URL: 'https://api.anthropic.com',
  OCR_FALLBACK_LLM_MODEL: 'claude-sonnet-5-5',
  OCR_FALLBACK_LLM_PROTOCOL: 'anthropic',
  OCR_FALLBACK_LLM_AUTH_HEADER: 'x-api-key',
  OCR_FALLBACK_EXTRA_BODY: '',
  OCR_NO_UPDATE: '1',
};

const providerFailureResult = JSON.stringify({
  status: 'partial',
  session_id: 'session-1',
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: 'partial',
    coverage: {
      selected: [
        { item_id: '0', path: 'src/a.ts' },
        { item_id: '1', path: 'src/b.ts' },
      ],
      completed: [{ item_id: '0', path: 'src/a.ts' }],
      failed: [{ item_id: '1', path: 'src/b.ts', classification: 'provider' }],
      waived: [],
      reused: [],
      excluded: [],
    },
  },
});

const budgetResult = JSON.stringify({
  status: 'partial',
  session_id: 'session-1',
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: 'partial',
    coverage: {
      selected: [{ item_id: '0', path: 'src/a.ts' }],
      completed: [],
      failed: [{ item_id: '0', path: 'src/a.ts', classification: 'budget' }],
      waived: [],
      reused: [],
      excluded: [],
    },
  },
});

const providerRunFailure = JSON.stringify({
  status: 'failed',
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: 'failed',
    run_failure: {
      classification: 'provider',
      reason: 'HTTP 429: insufficient quota',
    },
  },
});

const completeResult = JSON.stringify({
  status: 'complete',
  session_id: 'session-2',
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: 'complete',
    coverage: {
      selected: [{ item_id: '0', path: 'src/a.ts' }],
      completed: [{ item_id: '0', path: 'src/a.ts' }],
      failed: [],
      waived: [],
      reused: [],
      excluded: [],
    },
  },
});

const fakeCoverageScript = `#!/bin/sh
case "$2" in
  *ocr-resume.json) code="$RESUME_COVERAGE"; usable="$RESUME_USABLE" ;;
  *) code="$FIRST_COVERAGE"; usable="$FIRST_USABLE" ;;
esac
if [ "$usable" = false ]; then
  printf '%s\\n' "rejected $2" >&2
  exit 1
fi
printf '%s\\n' "coverage from $2"
exit "$code"
`;

const fakeOcrScript = `#!/bin/sh
if [ "$1" = "config" ]; then
  printf '%s\\n' "$*" >> config-commands
  exit 0
fi
printf '%s\\n' "$*" >> review-arguments
printf '%s|%s|%s\\n' "$OCR_LLM_TOKEN" "$OCR_LLM_PROTOCOL" "$OCR_LLM_MODEL" >> review-env
printf '%s' "$RESUME_BODY"
exit "$RESUME_CODE"
`;

it.effect.each([
  {
    name: 'primary when both secrets are set',
    modelToken: 'openai-key',
    fallbackToken: 'anthropic-key',
    exitCode: 0,
    provider: 'primary',
  },
  {
    name: 'fallback when only the fallback secret is set',
    modelToken: '',
    fallbackToken: 'anthropic-key',
    exitCode: 0,
    provider: 'fallback',
  },
  {
    name: 'error when neither secret is set',
    modelToken: '',
    fallbackToken: '',
    exitCode: 1,
    provider: undefined,
  },
])(
  'selects $name in Check the model token',
  ({ modelToken, fallbackToken, exitCode, provider }) =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Check the model token');

      const result = yield* runShell(root, script, {
        GITHUB_OUTPUT: 'output',
        MODEL_TOKEN: modelToken,
        FALLBACK_MODEL_TOKEN: fallbackToken,
      });

      const output = yield* readOutput(root, 'output');

      expect(result.exitCode, result.stderr).toBe(exitCode);
      const outputs = githubOutputs(output ?? '');

      expect(outputs.get('provider')).toBe(provider);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'configures OCR with Anthropic fallback defaults when ACTIVE_PROVIDER is fallback',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Configure OCR');

      yield* writeExecutable(join(root, 'bin/ocr'), '#!/bin/sh\nprintf "%s\\n" "$*" >> commands\n');

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        ACTIVE_PROVIDER: 'fallback',
      });

      const output = yield* readOutput(root, 'commands');
      const commands = (output ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(commands).toContain('config set llm.url https://api.anthropic.com');
      expect(commands).toContain('config set llm.model claude-sonnet-5-5');
      expect(commands).toContain('config set llm.protocol anthropic');
      expect(commands).toContain('config set llm.auth_header x-api-key');
      expect(commands.some((line) => line.includes('llm.extra_body'))).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'passes the fallback token in Run the review when ACTIVE_PROVIDER is fallback',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Run the review');

      yield* writeExecutable(
        join(root, 'bin/ocr'),
        '#!/bin/sh\nprintf "%s|%s\\n" "$OCR_LLM_TOKEN" "$OCR_LLM_PROTOCOL" >> run-env\nprintf "{}"\n',
      );

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        ACTIVE_PROVIDER: 'fallback',
        MODEL_TOKEN: 'openai-key',
        FALLBACK_MODEL_TOKEN: 'anthropic-key',
        MERGE_BASE: 'base-sha',
        HEAD_SHA: 'head-sha',
        OCR_RULE: 'docs/stomme/ocr-rules.json',
        GITHUB_ENV: 'env-file',
        GITHUB_OUTPUT: 'output',
      });

      const runEnv = yield* readOutput(root, 'run-env');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(runEnv?.trim()).toBe('anthropic-key|anthropic');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'switches to Claude fallback on a resumable provider failure and passes --model',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'ocr-result.json': providerFailureResult });
      const script = yield* shellScript('Classify and resume the review');

      yield* writeExecutable(join(root, 'bin/stomme'), fakeCoverageScript);
      yield* writeExecutable(join(root, 'bin/ocr'), fakeOcrScript);

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        GITHUB_OUTPUT: 'output',
        STOMME: join(root, 'bin/stomme'),
        ACTIVE_PROVIDER: 'primary',
        MODEL_TOKEN: 'openai-key',
        FALLBACK_MODEL_TOKEN: 'anthropic-key',
        MERGE_BASE: 'merge-base',
        HEAD_SHA: 'head-sha',
        OCR_RULE: 'docs/stomme/ocr-rules.json',
        OCR_EXIT_CODE: '1',
        FIRST_COVERAGE: '2',
        FIRST_USABLE: 'true',
        RESUME_COVERAGE: '0',
        RESUME_USABLE: 'true',
        RESUME_CODE: '0',
        RESUME_BODY: completeResult,
      });

      const outputs = githubOutputs((yield* readOutput(root, 'output')) ?? '');

      const configCommands = ((yield* readOutput(root, 'config-commands')) ?? '')
        .trim()
        .split('\n');

      const reviewArgs = ((yield* readOutput(root, 'review-arguments')) ?? '').trim().split('\n');
      const reviewEnv = ((yield* readOutput(root, 'review-env')) ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(outputs.get('post_resumed')).toBe('true');
      expect(configCommands).toContain('config set llm.url https://api.anthropic.com');
      expect(configCommands).toContain('config set llm.model claude-sonnet-5-5');
      expect(configCommands).toContain('config set llm.protocol anthropic');
      expect(configCommands).toContain('config set llm.auth_header x-api-key');
      expect(configCommands).toContain('config set llm.extra_body {}');

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --model claude-sonnet-5-5 --rule docs/stomme/ocr-rules.json --format json --audience agent',
      ]);

      expect(reviewEnv).toEqual(['anthropic-key|anthropic|claude-sonnet-5-5']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'falls back with a fresh review when primary fails with a provider run_failure and no session',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'ocr-result.json': providerRunFailure });
      const script = yield* shellScript('Classify and resume the review');

      yield* writeExecutable(join(root, 'bin/stomme'), fakeCoverageScript);
      yield* writeExecutable(join(root, 'bin/ocr'), fakeOcrScript);

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        GITHUB_OUTPUT: 'output',
        STOMME: join(root, 'bin/stomme'),
        ACTIVE_PROVIDER: 'primary',
        MODEL_TOKEN: 'openai-key',
        FALLBACK_MODEL_TOKEN: 'anthropic-key',
        MERGE_BASE: 'merge-base',
        HEAD_SHA: 'head-sha',
        OCR_RULE: 'docs/stomme/ocr-rules.json',
        OCR_EXIT_CODE: '1',
        FIRST_COVERAGE: '1',
        FIRST_USABLE: 'true',
        RESUME_COVERAGE: '0',
        RESUME_USABLE: 'true',
        RESUME_CODE: '0',
        RESUME_BODY: completeResult,
      });

      const outputs = githubOutputs((yield* readOutput(root, 'output')) ?? '');
      const reviewArgs = ((yield* readOutput(root, 'review-arguments')) ?? '').trim().split('\n');
      const reviewEnv = ((yield* readOutput(root, 'review-env')) ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(outputs.get('post_resumed')).toBe('true');

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --rule docs/stomme/ocr-rules.json --format json --audience agent --timeout 15',
      ]);

      expect(reviewEnv).toEqual(['anthropic-key|anthropic|claude-sonnet-5-5']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'keeps the primary provider on a budget partial resume even when a fallback token is configured',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'ocr-result.json': budgetResult });
      const script = yield* shellScript('Classify and resume the review');

      yield* writeExecutable(join(root, 'bin/stomme'), fakeCoverageScript);
      yield* writeExecutable(join(root, 'bin/ocr'), fakeOcrScript);

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        GITHUB_OUTPUT: 'output',
        STOMME: join(root, 'bin/stomme'),
        ACTIVE_PROVIDER: 'primary',
        MODEL_TOKEN: 'openai-key',
        FALLBACK_MODEL_TOKEN: 'anthropic-key',
        MERGE_BASE: 'merge-base',
        HEAD_SHA: 'head-sha',
        OCR_RULE: 'docs/stomme/ocr-rules.json',
        OCR_EXIT_CODE: '0',
        FIRST_COVERAGE: '2',
        FIRST_USABLE: 'true',
        RESUME_COVERAGE: '0',
        RESUME_USABLE: 'true',
        RESUME_CODE: '0',
        RESUME_BODY: completeResult,
      });

      const outputs = githubOutputs((yield* readOutput(root, 'output')) ?? '');
      const configCommands = yield* readOutput(root, 'config-commands');
      const reviewArgs = ((yield* readOutput(root, 'review-arguments')) ?? '').trim().split('\n');
      const reviewEnv = ((yield* readOutput(root, 'review-env')) ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(configCommands).toBeUndefined();

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --rule docs/stomme/ocr-rules.json --format json --audience agent',
      ]);

      expect(reviewEnv).toEqual(['openai-key|openai-responses|gpt-6.2-sol']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'caps total attempts at three when both primary and fallback fail on the provider',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'ocr-result.json': providerFailureResult });
      const script = yield* shellScript('Classify and resume the review');

      yield* writeExecutable(join(root, 'bin/stomme'), fakeCoverageScript);
      yield* writeExecutable(join(root, 'bin/ocr'), fakeOcrScript);

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        GITHUB_OUTPUT: 'output',
        STOMME: join(root, 'bin/stomme'),
        ACTIVE_PROVIDER: 'primary',
        MODEL_TOKEN: 'openai-key',
        FALLBACK_MODEL_TOKEN: 'anthropic-key',
        MERGE_BASE: 'merge-base',
        HEAD_SHA: 'head-sha',
        OCR_RULE: 'docs/stomme/ocr-rules.json',
        OCR_EXIT_CODE: '1',
        FIRST_COVERAGE: '2',
        FIRST_USABLE: 'true',
        RESUME_COVERAGE: '2',
        RESUME_USABLE: 'true',
        RESUME_CODE: '1',
        RESUME_BODY: providerFailureResult,
      });

      const outputs = githubOutputs((yield* readOutput(root, 'output')) ?? '');
      const reviewArgs = ((yield* readOutput(root, 'review-arguments')) ?? '').trim().split('\n');
      const reviewEnv = ((yield* readOutput(root, 'review-env')) ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('1');
      expect(outputs.get('reason')).toMatch(/provider.*3.*src\/b\.ts/);
      expect(reviewArgs).toHaveLength(2);

      expect(reviewEnv).toEqual([
        'anthropic-key|anthropic|claude-sonnet-5-5',
        'anthropic-key|anthropic|claude-sonnet-5-5',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
