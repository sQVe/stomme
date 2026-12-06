import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { runGithubStep } from './ocrReviewRunner.ts';

const rulesPath = 'docs/stomme/ocr-rules.json';
const packageRule = 'ocr-rules/packages.md';
const typeScriptRule = 'ocr-rules/typescript.md';

const checkRuleFiles = (rules: readonly string[], files: Readonly<Record<string, string>>) => {
  const ruleList = rules.map((rule) => ({ path: '**/*.ts', rule }));

  return runOnDisk(
    runGithubStep('Check the rule files', {
      files: { ...files, [rulesPath]: JSON.stringify({ rules: ruleList }) },
      variables: { OCR_RULE: rulesPath },
    }),
  );
};

it('accepts a workflow rule file whose referenced texts exist', async () => {
  const result = await checkRuleFiles([packageRule, typeScriptRule], {
    [`docs/stomme/${packageRule}`]: 'Package guide',
    [`docs/stomme/${typeScriptRule}`]: 'TypeScript guide',
  });

  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.observation.failures).toEqual([]);
});

it('reports only the missing rule text', async () => {
  const result = await checkRuleFiles([packageRule, typeScriptRule], {
    [`docs/stomme/${typeScriptRule}`]: 'TypeScript guide',
  });

  expect(result.exitCode).toBe(1);
  expect(result.observation.failures).toHaveLength(1);
  expect(result.observation.failures[0]).toContain(rulesPath);
  expect(result.observation.failures[0]).toContain(packageRule);
  expect(result.observation.failures[0]).not.toContain(typeScriptRule);
});

it('rejects a directory where OCR expects a rule text', async () => {
  const result = await checkRuleFiles([typeScriptRule], {
    [`docs/stomme/${typeScriptRule}/keep`]: '',
  });

  expect(result.exitCode).toBe(1);
  expect(result.observation.failures[0]).toContain(typeScriptRule);
});

it.each(['Keep modules small.', 'Read docs/guide.md'])(
  'accepts the inline rule %j',
  async (rule) => {
    const result = await checkRuleFiles([rule], {});

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.observation.failures).toEqual([]);
  },
);

it('reports each missing path with an extension OCR treats as a rule file', async () => {
  const rules = ['ocr-rules/a.MD', 'ocr-rules/b.txt', 'ocr-rules/c.markdown'];
  const result = await checkRuleFiles(rules, {});

  expect(result.exitCode).toBe(1);

  for (const rule of rules) {
    expect(result.observation.failures[0]).toContain(rule);
  }
});
