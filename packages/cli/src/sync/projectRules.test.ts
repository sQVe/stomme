import { expect, it } from 'vitest';

import { namesRuleTextFile, parseProjectRules } from './projectRules.ts';

const oneRule = (rule: Readonly<Record<string, unknown>>) => JSON.stringify({ rules: [rule] });

it('parseProjectRules reads the rules, the include patterns and the exclude patterns', () => {
  const text = JSON.stringify({
    rules: [
      { name: 'source', path: 'src/**', rule: 'Keep modules small.' },
      { name: 'web-app2', path: 'tests/**', rule: 'Name the behavior.' },
    ],
    include: ['src/**'],
    exclude: ['fixtures/**'],
  });

  expect(parseProjectRules(text)).toEqual({
    kind: 'valid',
    rules: {
      rules: [
        { name: 'source', path: 'src/**', rule: 'Keep modules small.' },
        { name: 'web-app2', path: 'tests/**', rule: 'Name the behavior.' },
      ],
      include: ['src/**'],
      exclude: ['fixtures/**'],
    },
  });
});

it('parseProjectRules reads a file with only filters as no rules', () => {
  expect(parseProjectRules('{"exclude":["fixtures/**"]}')).toEqual({
    kind: 'valid',
    rules: { rules: [], include: [], exclude: ['fixtures/**'] },
  });
});

it.each([
  { name: 'text that is not JSON', text: '{' },
  { name: 'a root that is a list', text: '[[]]' },
  { name: 'rules that are null', text: '{"rules":null}' },
  { name: 'a key it does not know', text: '{"rules":[],"model":"x"}' },
  { name: 'a rule that is a list', text: '{"rules":[["src/**","x"]]}' },
  { name: 'an include pattern that is not text', text: '{"include":[1]}' },
  {
    name: 'a rule that sets merge_system_rule',
    text: oneRule({ name: 'web', path: 'src/**', rule: 'x', merge_system_rule: true }),
  },
  {
    name: 'a rule that names a language',
    text: oneRule({ name: 'web', path: 'src/**', rule: 'x', language: 'typescript' }),
  },
  { name: 'a rule without a path', text: oneRule({ name: 'web', rule: 'x' }) },
  { name: 'a rule without a rule text', text: oneRule({ name: 'web', path: 'src/**' }) },
  { name: 'a rule without a name', text: oneRule({ path: 'src/**', rule: 'x' }) },
  { name: 'a rule with an empty name', text: oneRule({ name: '', path: 'src/**', rule: 'x' }) },
  ...['Packages', 'a/b', '-a', 'a-', 'a--b', 'a b', '..', 'a.md'].map((name) => ({
    name: `the rule name "${name}", which cannot name a file`,
    text: oneRule({ name, path: 'src/**', rule: 'x' }),
  })),
  {
    name: 'the rule name typescript, which names the language rule text',
    text: oneRule({ name: 'typescript', path: 'src/**', rule: 'x' }),
  },
  {
    name: 'two rules with one name',
    text: JSON.stringify({
      rules: [
        { name: 'web', path: 'src/**', rule: 'x' },
        { name: 'web', path: 'lib/**', rule: 'y' },
      ],
    }),
  },
  { name: 'an empty path', text: oneRule({ name: 'web', path: '', rule: 'x' }) },
  { name: 'a path of spaces and tabs', text: oneRule({ name: 'web', path: '  \t', rule: 'x' }) },
  { name: 'an empty rule text', text: oneRule({ name: 'web', path: 'src/**', rule: '' }) },
  {
    name: 'a rule text of spaces and line breaks',
    text: oneRule({ name: 'web', path: 'src/**', rule: ' \n\t' }),
  },
  {
    name: 'a second rule with an empty path',
    text: JSON.stringify({
      rules: [
        { name: 'one', path: 'src/**', rule: 'x' },
        { name: 'two', path: ' ', rule: 'y' },
      ],
    }),
  },
])('parseProjectRules refuses $name', ({ text }) => {
  expect(parseProjectRules(text).kind).toBe('broken');
});

it.each(['review.md', 'review.MD', 'docs/review.markdown', '../review.txt', 'review.TxT'])(
  'namesRuleTextFile reads the rule "%s" as a file, as OCR does',
  (rule) => {
    expect(namesRuleTextFile(rule)).toBe(true);
  },
);

it.each(['Read docs/foo.md', 'Read\ndocs/foo.md', 'review.mdx', 'Keep modules small.'])(
  'namesRuleTextFile reads the rule "%s" as the rule text itself',
  (rule) => {
    expect(namesRuleTextFile(rule)).toBe(false);
  },
);
