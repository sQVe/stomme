import stylelint from 'stylelint';
import type { Config } from 'stylelint';
import { describe, expect, it } from 'vitest';

import shared from './stylelint.ts';

const brokenRules = async (code: string, config: Config = shared) => {
  const { results } = await stylelint.lint({ code, config });
  const warnings = results.flatMap((result) => result.warnings);

  return warnings.map(({ rule }) => rule);
};

const blocksWithoutBlankLine = '.a {\n  margin: 0;\n}\n.b {\n  margin: 0;\n}\n';

describe('the shared Stylelint config', () => {
  it.each([
    [blocksWithoutBlankLine, 'rule-empty-line-before'],
    ['.a {\n  margin: 0;\n  &:hover {\n    margin: 1px;\n  }\n}\n', 'rule-empty-line-before'],
    ['.a { & .b { &:hover { margin: 0; } } }', 'max-nesting-depth'],
    ['.a { colr: red; }', 'property-no-unknown'],
    ['.a { color: rgba(0, 0, 0, 0.5); }', 'color-function-notation'],
    ["@import url('a.css');", 'import-notation'],
    [
      '/* stylelint-disable-next-line color-named -- Unused. */\n.a { margin: 0; }',
      '--report-needless-disables',
    ],
    [
      '/* stylelint-disable-next-line property-no-unknown */\n.a { colr: red; }',
      '--report-descriptionless-disables',
    ],
  ])('%s breaks a rule', async (code, rule) => {
    expect(await brokenRules(code)).toContain(rule);
  });

  it.each([
    ['one level of nesting', '.a {\n  margin: 0;\n\n  &:hover {\n    margin: 1px;\n  }\n}\n'],
    ['nesting inside a media query', '@media print { .a { &:hover { margin: 0; } } }'],
    ['a camelCase class', '.fileHeader { margin: 0; }'],
    ['a kebab-case class', '.file-header { margin: 0; }'],
    ['short and long hex colors', '.a { color: #fff; background: #ffffff; }'],
    [
      'tokens in groups',
      ':root {\n  --space-1: 1px;\n\n  --radius-1: 1px;\n  --radius-2: 2px;\n}\n',
    ],
    ['an import into a layer', "@import './a.css' layer(kit);"],
    [
      'a disable comment with a reason',
      '/* stylelint-disable-next-line property-no-unknown -- A library reads it. */\n.a { colr: red; }',
    ],
  ])('allows %s', async (_name, code) => {
    expect(await brokenRules(code)).toEqual([]);
  });

  it('says what to change', async () => {
    const { report } = await stylelint.lint({
      code: blocksWithoutBlankLine,
      config: shared,
      formatter: 'string',
    });

    expect(report).toContain('Expected empty line before rule');
  });

  it('adds the missing blank line when fixing', async () => {
    const { code } = await stylelint.lint({
      code: blocksWithoutBlankLine,
      config: shared,
      fix: true,
    });

    expect(code).toBe('.a {\n  margin: 0;\n}\n\n.b {\n  margin: 0;\n}\n');
  });
});
