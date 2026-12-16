import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { githubOutputs, readOutput, runShell, shellScript } from './ocrReviewRunner.ts';
import { writeExecutable } from './writeExecutable.ts';

interface FallbackClassifyOptions {
  readonly first: string;
  readonly ocrExit: string;
  readonly firstCoverage: string;
  readonly activeProvider?: 'primary' | 'fallback';
  readonly modelToken?: string;
  readonly fallbackToken?: string;
  readonly fallbackExtraBody?: string;
  readonly firstUsable?: string;
  readonly resumeBody?: string;
  readonly resumeCoverage?: string;
  readonly resumeCode?: string;
}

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

const inputRunFailure = JSON.stringify({
  status: 'failed',
  session_id: 'session-1',
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: 'failed',
    run_failure: {
      classification: 'input',
      reason: 'invalid review ref',
    },
    coverage: {
      selected: [{ item_id: '0', path: 'src/a.ts' }],
      completed: [],
      failed: [{ item_id: '0', path: 'src/a.ts', classification: 'provider' }],
      waived: [],
      reused: [],
      excluded: [],
    },
  },
});

const sessionlessProviderFailure = JSON.stringify({
  status: 'partial',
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

const completeResult = JSON.stringify({
  status: 'complete',
  session_id: 'session-2',
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: 'complete',
    coverage: {
      selected: [
        { item_id: '0', path: 'src/a.ts' },
        { item_id: '1', path: 'src/b.ts' },
      ],
      completed: [{ item_id: '1', path: 'src/b.ts' }],
      failed: [],
      waived: [],
      reused: [{ item_id: '0', path: 'src/a.ts' }],
      excluded: [],
    },
  },
});

const fakeCoverageScript = `#!/bin/sh
printf 'coverage|%s|%s|%s\\n' "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" "\${OCR_LLM_TOKEN-unset}" >> child-env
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

// Tracks config writes in a state file so review assertions check the actual
// configured provider rather than env vars OCR ignores when config.json exists.
const fakeOcrScript = `#!/bin/sh
state_dir="ocr-state"
mkdir -p "$state_dir"
if [ "$1" = "config" ] && [ "$2" = "set" ]; then
  printf 'config|%s|%s|%s\\n' "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" "\${OCR_LLM_TOKEN-unset}" >> child-env
  printf '%s' "$4" > "$state_dir/$3"
  printf '%s\\n' "$*" >> config-commands
  exit 0
fi
printf 'review|%s|%s|%s\\n' "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" "\${OCR_LLM_TOKEN-unset}" >> child-env
url="$(cat "$state_dir/llm.url" 2>/dev/null || printf 'initial')"
model="$(cat "$state_dir/llm.model" 2>/dev/null || printf 'initial')"
protocol="$(cat "$state_dir/llm.protocol" 2>/dev/null || printf 'initial')"
auth_header="$(cat "$state_dir/llm.auth_header" 2>/dev/null || printf '')"
extra_body="$(cat "$state_dir/llm.extra_body" 2>/dev/null || printf '')"
printf '%s\\n' "$*" >> review-arguments
printf '%s|%s|%s|%s|%s|%s\\n' "$OCR_LLM_TOKEN" "$url" "$model" "$protocol" "$auth_header" "$extra_body" >> review-state
printf '%s' "$RESUME_BODY"
exit "$RESUME_CODE"
`;

const runFallbackClassify = Effect.fn('runFallbackClassify')(function* (
  options: FallbackClassifyOptions,
) {
  const root = yield* writeProject({ 'ocr-result.json': options.first });
  const script = yield* shellScript('Classify and resume the review');

  yield* writeExecutable(join(root, 'bin/stomme'), fakeCoverageScript);
  yield* writeExecutable(join(root, 'bin/ocr'), fakeOcrScript);

  const result = yield* runShell(root, script, {
    ...fallbackDefaults,
    OCR_FALLBACK_EXTRA_BODY: options.fallbackExtraBody ?? '',
    GITHUB_OUTPUT: 'output',
    STOMME: join(root, 'bin/stomme'),
    ACTIVE_PROVIDER: options.activeProvider ?? 'primary',
    MODEL_TOKEN: options.modelToken ?? 'openai-key',
    FALLBACK_MODEL_TOKEN: options.fallbackToken ?? 'anthropic-key',
    MERGE_BASE: 'merge-base',
    HEAD_SHA: 'head-sha',
    OCR_RULE: 'docs/stomme/ocr-rules.json',
    OCR_EXIT_CODE: options.ocrExit,
    FIRST_COVERAGE: options.firstCoverage,
    FIRST_USABLE: options.firstUsable ?? 'true',
    RESUME_COVERAGE: options.resumeCoverage ?? '0',
    RESUME_USABLE: 'true',
    RESUME_CODE: options.resumeCode ?? '0',
    RESUME_BODY: options.resumeBody ?? completeResult,
  });

  const output = (yield* readOutput(root, 'output')) ?? '';
  const configText = yield* readOutput(root, 'config-commands');
  const argsText = yield* readOutput(root, 'review-arguments');
  const stateText = yield* readOutput(root, 'review-state');
  const childEnvText = yield* readOutput(root, 'child-env');

  return {
    result,
    outputs: githubOutputs(output),
    configCommands: configText === undefined ? undefined : configText.trim().split('\n'),
    reviewArgs: argsText === undefined ? [] : argsText.trim().split('\n'),
    reviewState: stateText === undefined ? [] : stateText.trim().split('\n'),
    childEnv: childEnvText === undefined ? [] : childEnvText.trim().split('\n'),
  };
});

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
      const outputs = githubOutputs(output ?? '');

      expect(result.exitCode, result.stderr).toBe(exitCode);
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
  'writes fallback extra body in Configure OCR when OCR_FALLBACK_EXTRA_BODY is non-empty',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Configure OCR');

      yield* writeExecutable(join(root, 'bin/ocr'), '#!/bin/sh\nprintf "%s\\n" "$*" >> commands\n');

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        ACTIVE_PROVIDER: 'fallback',
        OCR_FALLBACK_EXTRA_BODY: '{"thinking": {"type": "disabled"}}',
      });

      const output = yield* readOutput(root, 'commands');
      const commands = (output ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(commands).toContain('config set llm.extra_body {"thinking": {"type": "disabled"}}');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'passes only OCR_LLM_TOKEN to ocr review and strips raw key variables in Run the review',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Run the review');

      yield* writeExecutable(
        join(root, 'bin/ocr'),
        `#!/bin/sh
printf "%s|%s|%s\\n" "\${OCR_LLM_TOKEN-unset}" "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" >> run-env
printf "{}"
`,
      );

      const result = yield* runShell(root, script, {
        ...fallbackDefaults,
        OCR_LLM_TOKEN: 'selected-key',
        MERGE_BASE: 'base-sha',
        HEAD_SHA: 'head-sha',
        OCR_RULE: 'docs/stomme/ocr-rules.json',
        GITHUB_ENV: 'env-file',
        GITHUB_OUTPUT: 'output',
      });

      const runEnv = yield* readOutput(root, 'run-env');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(runEnv?.trim()).toBe('selected-key|unset|unset');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'switches to Claude fallback on a resumable provider failure and clears empty extra body',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs, reviewState, childEnv } =
        yield* runFallbackClassify({
          first: providerFailureResult,
          ocrExit: '1',
          firstCoverage: '2',
        });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(outputs.get('post_resumed')).toBe('true');
      expect(configCommands).toContain('config set llm.extra_body {}');

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --model claude-sonnet-5-5 --rule docs/stomme/ocr-rules.json --format json --audience agent',
      ]);

      expect(reviewState).toEqual([
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{}',
      ]);

      expect(childEnv).toEqual([
        'coverage|unset|unset|unset',
        'config|unset|unset|unset',
        'config|unset|unset|unset',
        'config|unset|unset|unset',
        'config|unset|unset|unset',
        'config|unset|unset|unset',
        'review|unset|unset|anthropic-key',
        'coverage|unset|unset|unset',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'writes a non-empty fallback extra body when switching providers',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewState } = yield* runFallbackClassify({
        first: providerFailureResult,
        ocrExit: '1',
        firstCoverage: '2',
        fallbackExtraBody: '{"thinking": {"type": "disabled"}}',
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');

      expect(configCommands).toContain(
        'config set llm.extra_body {"thinking": {"type": "disabled"}}',
      );

      expect(reviewState).toEqual([
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{"thinking": {"type": "disabled"}}',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'uses the fallback token without reconfiguring when Classify starts on ACTIVE_PROVIDER=fallback',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs, reviewState } =
        yield* runFallbackClassify({
          first: providerFailureResult,
          ocrExit: '1',
          firstCoverage: '2',
          activeProvider: 'fallback',
          modelToken: '',
        });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(configCommands).toBeUndefined();

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --model claude-sonnet-5-5 --rule docs/stomme/ocr-rules.json --format json --audience agent',
      ]);

      expect(reviewState).toEqual(['anthropic-key|initial|initial|initial||']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'does not fall back on an input run_failure even with a session and fallback token',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs } = yield* runFallbackClassify({
        first: inputRunFailure,
        ocrExit: '1',
        firstCoverage: '1',
        firstUsable: 'true',
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('1');
      expect(outputs.get('reason')).toBe('invalid review ref');
      expect(configCommands).toBeUndefined();
      expect(reviewArgs).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'starts a fresh fallback review on a sessionless primary provider failure when fallback token is set',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs, reviewState } =
        yield* runFallbackClassify({
          first: sessionlessProviderFailure,
          ocrExit: '1',
          firstCoverage: '2',
          firstUsable: 'true',
        });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(outputs.get('post_resumed')).toBe('true');
      expect(configCommands).toHaveLength(5);

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --rule docs/stomme/ocr-rules.json --format json --audience agent --timeout 15',
      ]);

      expect(reviewState).toEqual([
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{}',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stops without retrying on a sessionless provider failure when no fallback switch is available',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs } = yield* runFallbackClassify({
        first: sessionlessProviderFailure,
        ocrExit: '1',
        firstCoverage: '2',
        firstUsable: 'true',
        fallbackToken: '',
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('1');
      expect(outputs.get('reason')).toMatch(/provider.*1.*src\/b\.ts/);
      expect(configCommands).toBeUndefined();
      expect(reviewArgs).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'keeps the primary provider on a budget partial resume even when a fallback token is configured',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs, reviewState } =
        yield* runFallbackClassify({
          first: budgetResult,
          ocrExit: '0',
          firstCoverage: '2',
        });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(configCommands).toBeUndefined();

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --rule docs/stomme/ocr-rules.json --format json --audience agent',
      ]);

      expect(reviewState).toEqual(['openai-key|initial|initial|initial||']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'caps total attempts at three and reconfigures only once when both providers fail',
  () =>
    Effect.gen(function* () {
      const { result, outputs, configCommands, reviewArgs, reviewState } =
        yield* runFallbackClassify({
          first: providerFailureResult,
          ocrExit: '1',
          firstCoverage: '2',
          resumeBody: providerFailureResult,
          resumeCoverage: '2',
          resumeCode: '1',
        });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('1');
      expect(outputs.get('reason')).toMatch(/provider.*3.*src\/b\.ts/);
      expect(configCommands).toHaveLength(5);
      expect(reviewArgs).toHaveLength(2);

      expect(reviewState).toEqual([
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{}',
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{}',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
