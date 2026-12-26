import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { writeExecutable } from '../writeExecutable.ts';
import { githubOutputs, readOutput, runShell, shellScript } from './runner.ts';
import { defaultProviders, loadWorkflow } from './workflow.ts';

type Tokens = readonly [openai: string, claude: string, gemini: string, secondClaude: string];

interface FallbackClassifyOptions {
  readonly first: string;
  readonly ocrExit: string;
  readonly firstCoverage: string;
  readonly activeProvider?: string;
  readonly tokens?: Tokens;
  readonly providers?: string;
  readonly firstUsable?: string;
  readonly resumeBody?: string;
  readonly resumeCoverage?: string;
  readonly resumeCode?: string;
}

const tokenEnvironment = ([openai, claude, gemini, secondClaude]: Tokens) => ({
  MODEL_TOKEN: openai,
  FALLBACK_MODEL_TOKEN: claude,
  SECOND_FALLBACK_MODEL_TOKEN: gemini,
  THIRD_FALLBACK_MODEL_TOKEN: secondClaude,
});

const loadDefaultProviders = loadWorkflow().pipe(Effect.map(defaultProviders));

const claudeWithExtraBody = JSON.stringify([
  { url: 'https://api.openai.com/v1', model: 'gpt-6.2-sol', protocol: 'openai-responses' },
  {
    url: 'https://api.anthropic.com',
    model: 'claude-sonnet-5-5',
    protocol: 'anthropic',
    auth_header: 'x-api-key',
    extra_body: { thinking: { type: 'disabled' } },
  },
]);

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
printf 'coverage|%s|%s|%s|%s|%s\\n' "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" "\${SECOND_FALLBACK_MODEL_TOKEN-unset}" "\${THIRD_FALLBACK_MODEL_TOKEN-unset}" "\${OCR_LLM_TOKEN-unset}" >> child-env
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
  printf 'config|%s|%s|%s|%s|%s\\n' "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" "\${SECOND_FALLBACK_MODEL_TOKEN-unset}" "\${THIRD_FALLBACK_MODEL_TOKEN-unset}" "\${OCR_LLM_TOKEN-unset}" >> child-env
  printf '%s' "$4" > "$state_dir/$3"
  printf '%s\\n' "$*" >> config-commands
  exit 0
fi
printf 'review|%s|%s|%s|%s|%s\\n' "\${MODEL_TOKEN-unset}" "\${FALLBACK_MODEL_TOKEN-unset}" "\${SECOND_FALLBACK_MODEL_TOKEN-unset}" "\${THIRD_FALLBACK_MODEL_TOKEN-unset}" "\${OCR_LLM_TOKEN-unset}" >> child-env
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
    ...tokenEnvironment(options.tokens ?? ['openai-key', 'anthropic-key', '', '']),
    OCR_PROVIDERS: options.providers ?? (yield* loadDefaultProviders),
    GITHUB_OUTPUT: 'output',
    STOMME: join(root, 'bin/stomme'),
    ACTIVE_PROVIDER: options.activeProvider ?? '0',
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

it.effect.each<{ name: string; tokens: Tokens; exitCode: number; provider: string | undefined }>([
  {
    name: 'the first provider when every secret is set',
    tokens: ['openai-key', 'anthropic-key', 'gemini-key', 'anthropic-key-2'],
    exitCode: 0,
    provider: '0',
  },
  {
    name: 'the first provider that has a secret',
    tokens: ['', '', 'gemini-key', 'anthropic-key-2'],
    exitCode: 0,
    provider: '2',
  },
  {
    name: 'no provider when no secret is set',
    tokens: ['', '', '', ''],
    exitCode: 1,
    provider: undefined,
  },
])(
  'selects $name in Check the model token',
  ({ tokens, exitCode, provider }) =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Check the model token');

      const result = yield* runShell(root, script, {
        GITHUB_OUTPUT: 'output',
        OCR_PROVIDERS: yield* loadDefaultProviders,
        ...tokenEnvironment(tokens),
      });

      const output = yield* readOutput(root, 'output');
      const outputs = githubOutputs(output ?? '');

      expect(result.exitCode, result.stderr).toBe(exitCode);
      expect(outputs.get('provider')).toBe(provider);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each<{ name: string; providers: string; tokens?: Tokens; rejected?: number }>([
  { name: 'has no entry for a token', providers: '[]' },
  {
    name: 'has no entry for a later token',
    providers: '[{"url": "https://api.example.test", "model": "a", "protocol": "openai"}]',
    tokens: ['openai-key', '', 'gemini-key', ''],
    rejected: 3,
  },
  {
    name: 'leaves out a model',
    providers: '[{"url": "https://api.example.test", "protocol": "openai"}]',
  },
  { name: 'is not JSON', providers: 'openai' },
  {
    name: 'names an unknown protocol',
    providers: '[{"url": "https://api.example.test", "model": "a", "protocol": "opnai"}]',
  },
  {
    name: 'passes a list as extra body',
    providers:
      '[{"url": "https://api.example.test", "model": "a", "protocol": "openai", "extra_body": []}]',
  },
  {
    name: 'passes a number as auth header',
    providers:
      '[{"url": "https://api.example.test", "model": "a", "protocol": "openai", "auth_header": 1}]',
  },
])(
  'rejects a providers input that $name',
  ({ providers, tokens = ['openai-key', '', '', ''], rejected = 1 }) =>
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const script = yield* shellScript('Check the model token');

      const result = yield* runShell(root, script, {
        GITHUB_OUTPUT: 'output',
        OCR_PROVIDERS: providers,
        ...tokenEnvironment(tokens),
      });

      expect(result.exitCode).toBe(1);

      expect(result.stdout).toContain(
        `The providers input has no valid entry for token ${rejected}`,
      );

      expect(yield* readOutput(root, 'output')).toBeUndefined();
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
        ACTIVE_PROVIDER: '1',
        OCR_PROVIDERS: yield* loadDefaultProviders,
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
        ACTIVE_PROVIDER: '1',
        OCR_PROVIDERS: claudeWithExtraBody,
      });

      const output = yield* readOutput(root, 'commands');
      const commands = (output ?? '').trim().split('\n');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(commands).toContain('config set llm.extra_body {"thinking":{"type":"disabled"}}');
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
        'review --from merge-base --to head-sha --resume session-1 --model claude-sonnet-5-5 --rule docs/stomme/ocr-rules.json --format json --audience agent --effort low',
      ]);

      expect(reviewState).toEqual([
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{}',
      ]);

      expect(childEnv).toEqual([
        'coverage|unset|unset|unset|unset|unset',
        'config|unset|unset|unset|unset|unset',
        'config|unset|unset|unset|unset|unset',
        'config|unset|unset|unset|unset|unset',
        'config|unset|unset|unset|unset|unset',
        'config|unset|unset|unset|unset|unset',
        'review|unset|unset|unset|unset|anthropic-key',
        'coverage|unset|unset|unset|unset|unset',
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
        providers: claudeWithExtraBody,
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');

      expect(configCommands).toContain(
        'config set llm.extra_body {"thinking":{"type":"disabled"}}',
      );

      expect(reviewState).toEqual([
        'anthropic-key|https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{"thinking":{"type":"disabled"}}',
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
          activeProvider: '1',
          tokens: ['', 'anthropic-key', '', ''],
        });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('0');
      expect(configCommands).toBeUndefined();

      expect(reviewArgs).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --model claude-sonnet-5-5 --rule docs/stomme/ocr-rules.json --format json --audience agent --effort low',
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
        'review --from merge-base --to head-sha --rule docs/stomme/ocr-rules.json --format json --audience agent --effort low --timeout 15',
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
        tokens: ['openai-key', '', '', ''],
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
        'review --from merge-base --to head-sha --resume session-1 --rule docs/stomme/ocr-rules.json --format json --audience agent --effort low',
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

const claudeUrl = 'https://api.anthropic.com|claude-sonnet-5-5|anthropic|x-api-key|{}';

const geminiUrl =
  'https://generativelanguage.googleapis.com/v1beta/openai|gemini-helium|openai||{}';

it.effect.each<{ name: string; tokens: Tokens; attempts: string; states: string[] }>([
  {
    name: 'tries each provider in order and retries the last one',
    tokens: ['openai-key', 'anthropic-key', 'gemini-key', 'anthropic-key-2'],
    attempts: '5',
    states: [
      `anthropic-key|${claudeUrl}`,
      `gemini-key|${geminiUrl}`,
      `anthropic-key-2|${claudeUrl}`,
      `anthropic-key-2|${claudeUrl}`,
    ],
  },
  {
    name: 'skips a provider without a secret',
    tokens: ['openai-key', '', 'gemini-key', 'anthropic-key-2'],
    attempts: '4',
    states: [
      `gemini-key|${geminiUrl}`,
      `anthropic-key-2|${claudeUrl}`,
      `anthropic-key-2|${claudeUrl}`,
    ],
  },
])(
  '$name when every provider fails',
  ({ tokens, attempts, states }) =>
    Effect.gen(function* () {
      const { result, outputs, reviewState } = yield* runFallbackClassify({
        first: providerFailureResult,
        ocrExit: '1',
        firstCoverage: '2',
        tokens,
        resumeBody: providerFailureResult,
        resumeCoverage: '2',
        resumeCode: '1',
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(outputs.get('final')).toBe('1');
      expect(outputs.get('reason')).toContain(`after ${attempts} attempts`);
      expect(reviewState).toEqual(states);

      expect(result.stdout).toContain(
        '(gemini-helium) failed; switching to provider 4 (claude-sonnet-5-5)',
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
