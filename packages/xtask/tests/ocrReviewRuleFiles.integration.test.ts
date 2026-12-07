import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { runGithubStep } from './ocrReviewRunner.ts';

const rulesPath = 'docs/stomme/ocr-rules.json';
const packageRule = 'ocr-rules/packages.md';
const typeScriptRule = 'ocr-rules/typescript.md';

const checkRuleFiles = (rules: readonly string[], files: Readonly<Record<string, string>>) => {
  const ruleList = rules.map((rule) => ({ path: '**/*.ts', rule }));

  return runGithubStep('Check the rule files', {
    files: { ...files, [rulesPath]: JSON.stringify({ rules: ruleList }) },
    variables: { OCR_RULE: rulesPath },
  });
};

it.effect(
  'accepts a workflow rule file whose referenced texts exist',
  () =>
    Effect.gen(function* () {
      const result = yield* checkRuleFiles([packageRule, typeScriptRule], {
        [`docs/stomme/${packageRule}`]: 'Package guide',
        [`docs/stomme/${typeScriptRule}`]: 'TypeScript guide',
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.observation.failures).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'reports only the missing rule text',
  () =>
    Effect.gen(function* () {
      const result = yield* checkRuleFiles([packageRule, typeScriptRule], {
        [`docs/stomme/${typeScriptRule}`]: 'TypeScript guide',
      });

      expect(result.exitCode).toBe(1);
      expect(result.observation.failures).toHaveLength(1);
      expect(result.observation.failures[0]).toContain(rulesPath);
      expect(result.observation.failures[0]).toContain(packageRule);
      expect(result.observation.failures[0]).not.toContain(typeScriptRule);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'rejects a directory where OCR expects a rule text',
  () =>
    Effect.gen(function* () {
      const result = yield* checkRuleFiles([typeScriptRule], {
        [`docs/stomme/${typeScriptRule}/keep`]: '',
      });

      expect(result.exitCode).toBe(1);
      expect(result.observation.failures[0]).toContain(typeScriptRule);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each(['Keep modules small.', 'Read docs/guide.md'])(
  'accepts the inline rule %j',
  (rule) =>
    Effect.gen(function* () {
      const result = yield* checkRuleFiles([rule], {});

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.observation.failures).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'reports each missing path with an extension OCR treats as a rule file',
  () =>
    Effect.gen(function* () {
      const rules = ['ocr-rules/a.MD', 'ocr-rules/b.txt', 'ocr-rules/c.markdown'];
      const result = yield* checkRuleFiles(rules, {});

      expect(result.exitCode).toBe(1);

      for (const rule of rules) {
        expect(result.observation.failures[0]).toContain(rule);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
