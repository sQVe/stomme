import { describe, expect, it } from 'vitest';

import type { ComparedFile } from './problems.ts';
import { weakenedTestProblems } from './problems.ts';

const reference = 'refs/remotes/origin/main';

const file = (overrides: Partial<ComparedFile>): ComparedFile => ({
  base: 'src/a.test.ts',
  current: 'src/a.test.ts',
  baseText: '',
  currentText: '',
  added: [],
  ...overrides,
});

const deletedMessage = (name: string, line: number) =>
  `deletes the test case \`${name}\` declared on line ${line} where the change forked from \`${reference}\`; keep the case, or label the pull request \`stomme:deleted-tests\` when its behavior is gone`;

describe('weakenedTestProblems', () => {
  it('reports an added skip at its current line', () => {
    const files = [file({ added: [{ line: 4, text: "  it.skip('runs', () => {" }] })];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        line: 4,
        message: 'adds the test skip `it.skip(`; keep the test running',
      },
    ]);
  });

  it('reports an added todo test as a skip at its current line', () => {
    const files = [file({ added: [{ line: 6, text: "  it.todo('later');" }] })];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.test.ts', line: 6 },
    ]);
  });

  it('reports an added suppression at its current line', () => {
    const files = [file({ current: 'src/a.ts', added: [{ line: 2, text: '// @ts-ignore' }] })];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.ts',
        line: 2,
        message: 'adds the suppression `// @ts-ignore`; fix the finding instead of hiding it',
      },
    ]);
  });

  it('reports an added Stryker disable comment as a suppression', () => {
    const files = [
      file({
        current: 'src/a.ts',
        added: [{ line: 5, text: '  // Stryker disable next-line all' }],
      }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.ts', line: 5 },
    ]);
  });

  it('reports a deleted case at the base path with the line where the change forked', () => {
    const files = [
      file({ baseText: "it('kept', f);\n\nit('gone', f);\n", currentText: "it('kept', f);\n" }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        pullRequestOnly: true,
        message: deletedMessage('gone', 3),
      },
    ]);
  });

  it('reports a deleted case whose name was wrapped to the next line', () => {
    const files = [
      file({
        baseText: "it('kept', f);\n\nit.effect(\n  'wrapped gone',\n  () => Effect.void,\n);\n",
        currentText: "it('kept', f);\n",
      }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        pullRequestOnly: true,
        message: deletedMessage('wrapped gone', 3),
      },
    ]);
  });

  it('reports a deleted property test case', () => {
    const files = [
      file({
        baseText:
          "it('kept', f);\n\nit.effect.prop('holds', [Schema.String], () => Effect.void);\n",
        currentText: "it('kept', f);\n",
      }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.test.ts' },
    ]);
  });

  it('reports a deleted property test whose runner comes from a local helper', () => {
    const helper = "import { prop } from './testSupport.ts';\n";
    const files = [file({ baseText: `${helper}prop('holds', [], f);\n`, currentText: helper })];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.test.ts' },
    ]);
  });

  it('accepts a removed prop call in a file with no tests', () => {
    const files = [
      file({ base: 'src/ui.ts', current: 'src/ui.ts', baseText: "prop('title', value);\n" }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([]);
  });

  it.each([
    ["it('holds', f);", "prop('holds', value);"],
    ["it('holds', f);", "it.prop('holds', [], f, { skip: true });"],
    ["it.prop('holds', [], f);", "it('holds', f);"],
  ])('reports %s as deleted when %s takes its name', (baseText, currentText) => {
    const files = [file({ baseText, currentText })];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.test.ts' },
    ]);
  });

  it.each([
    ["it('holds', f);", "it.prop('holds', [], f);"],
    ["it.prop('holds', [], f);", "it('holds', f);"],
  ])('reports %s as deleted when another file adds %s', (baseText, currentText) => {
    const files = [
      file({ baseText, currentText: '' }),
      file({ base: 'src/b.test.ts', current: 'src/b.test.ts', currentText }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.test.ts' },
    ]);
  });

  it('reports a deleted test when a plain file starts to name @effect/vitest', () => {
    const helper = "prop('holds', value);\n";

    const files = [
      file({ baseText: "it('holds', f);\n", currentText: '' }),
      file({
        base: 'src/ui.ts',
        current: 'src/ui.ts',
        baseText: helper,
        currentText: `// @effect/vitest\n${helper}`,
      }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toMatchObject([
      { rule: 'weakened-test', path: 'src/a.test.ts' },
    ]);
  });

  it('accepts a property test moved to another file and runner', () => {
    const files = [
      file({ baseText: "it.prop('moved', [], f);\n", currentText: '' }),
      file({
        base: 'src/b.test.ts',
        current: 'src/b.test.ts',
        currentText: "it.effect.prop('moved', [], f);\n",
      }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([]);
  });

  it('reports a case whose file was deleted', () => {
    const files = [file({ baseText: "it('gone', f);\n", currentText: undefined })];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        pullRequestOnly: true,
        message: deletedMessage('gone', 1),
      },
    ]);
  });

  it('reports a renamed case as deleted', () => {
    const files = [file({ baseText: "it('old', f);\n", currentText: "it('new', f);\n" })];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        pullRequestOnly: true,
        message: deletedMessage('old', 1),
      },
    ]);
  });

  it('accepts a case moved to another file', () => {
    const files = [
      file({ baseText: "it('moved', f);\n", currentText: '' }),
      file({ base: 'src/b.test.ts', current: 'src/b.test.ts', currentText: "it('moved', f);\n" }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([]);
  });

  it('exempts one deleted case for each added case of the same name', () => {
    const files = [
      file({ baseText: "it('twin', f);\nit('twin', f);\n", currentText: '' }),
      file({ base: 'src/b.test.ts', current: 'src/b.test.ts', currentText: "it('twin', f);\n" }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        pullRequestOnly: true,
        message: deletedMessage('twin', 2),
      },
    ]);
  });

  it('compares a renamed file with its base path', () => {
    const files = [
      file({
        base: 'src/old.test.ts',
        current: 'src/new.test.ts',
        baseText: "it('kept', f);\n",
        currentText: "it('kept', f);\n",
      }),
    ];

    expect(weakenedTestProblems(files, reference, false)).toEqual([]);
  });

  it('drops deleted cases but keeps skips when deletions are approved', () => {
    const files = [
      file({
        baseText: "it('gone', f);\n",
        currentText: "xit('skipped', f);\n",
        added: [{ line: 1, text: "xit('skipped', f);" }],
      }),
    ];

    expect(weakenedTestProblems(files, reference, true)).toEqual([
      {
        rule: 'weakened-test',
        path: 'src/a.test.ts',
        line: 1,
        message: 'adds the test skip `xit(`; keep the test running',
      },
    ]);
  });
});
