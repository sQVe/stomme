import { describe, expect, it } from 'vitest';

import { addedMarker, caseDeclarations } from './forms.ts';

describe('addedMarker', () => {
  it.each([
    'it.skip(',
    'test.skip(',
    'describe.skip(',
    'suite.skip(',
    'xit(',
    'xtest(',
    'xdescribe(',
    'it.skip.each(',
    'test.skip.each(',
    'describe.skip.each(',
    'suite.skip.each(',
    'it.effect.skip(',
    'it.live.skip(',
    'it.scoped.skip(',
    'it.scopedLive.skip(',
    'prop.skip(',
    'it.prop.skip(',
    'it.skip.prop(',
    'test.prop.skip(',
    'test.skip.prop(',
    'it.effect.prop.skip(',
    'it.effect.skip.prop(',
    'it.live.prop.skip(',
    'it.live.skip.prop(',
    'it.scoped.prop.skip(',
    'it.scoped.skip.prop(',
    'it.scopedLive.prop.skip(',
    'it.scopedLive.skip.prop(',
    'it.todo(',
    'test.todo(',
    'describe.todo(',
    'suite.todo(',
    'it.effect.todo(',
    'it.live.todo(',
    'it.scoped.todo(',
    'it.scopedLive.todo(',
    'it.concurrent.todo(',
    'describe.concurrent.todo(',
    'test.todo.concurrent(',
    'it.todo.each(',
  ])('finds the skip %s at the start of a line', (marker) => {
    expect(addedMarker(`  ${marker}'case', () => {});`)).toEqual({ kind: 'skip', marker });
  });

  it.each([
    '// eslint-disable',
    '/* eslint-disable',
    '// oxlint-disable',
    '/* oxlint-disable',
    '// @ts-ignore',
    '// @ts-expect-error',
    '// @ts-nocheck',
    '// Stryker disable',
    '/* Stryker disable',
    '//Stryker disable',
    '/*Stryker disable',
  ])('finds the suppression %s at the start of a line', (marker) => {
    expect(addedMarker(`\t${marker} rest`)).toEqual({ kind: 'suppression', marker });
  });

  it.each([
    "const marker = 'it.skip(';",
    'run(); // @ts-ignore',
    'run(); // Stryker disable next-line all',
    '// Stryker restore all',
    '// Stryker disabled in local runs',
    "it('runs', () => {});",
    '/* @ts-ignore */',
    'it.skip.each,',
    'it.todo,',
    "const marker = 'it.todo(';",
  ])('finds no marker in %s', (line) => {
    expect(addedMarker(line)).toBeUndefined();
  });
});

it('finds a Stryker directive that starts the line after its comment opener', () => {
  expect(addedMarker('Stryker disable all */')).toEqual({
    kind: 'suppression',
    marker: 'Stryker disable',
  });
});

it('finds the tagged template form of a todo', () => {
  expect(addedMarker("it.todo.each`a | b`('adds');")).toEqual({
    kind: 'skip',
    marker: 'it.todo.each`',
  });
});

it('finds the tagged template form of a skip', () => {
  expect(addedMarker("test.skip.each`a | b`('adds', f);")).toEqual({
    kind: 'skip',
    marker: 'test.skip.each`',
  });
});

describe('caseDeclarations', () => {
  it.each([
    "it.effect('case', () => Effect.void);",
    "it.live('case', () => Effect.void);",
    "it.scoped('case', () => Effect.void);",
    "it.scopedLive('case', () => Effect.void);",
    "it.effect.skip('case', () => Effect.void);",
    "it.effect.only('case', () => Effect.void);",
    "it('case' /* note */, () => {});",
  ])('names the case in %s', (line) => {
    expect(caseDeclarations(line, 'src/a.test.ts')).toEqual([
      { kind: 'example', name: 'case', line: 1 },
    ]);
  });

  it('names a case whose arguments continue on the next line', () => {
    expect(caseDeclarations("it('first'\nit('second')", 'src/a.test.ts')).toEqual([
      { kind: 'example', name: 'first', line: 1 },
      { kind: 'example', name: 'second', line: 2 },
    ]);
  });

  it('names each case with its line', () => {
    const text = [
      "it('runs', () => {});",
      '',
      '  test("adds \\"one\\"", () => {});',
      "it.skip('skipped', () => {});",
      "it.only('only', () => {});",
      "test.only('only test', () => {});",
      "test.skip('skipped test', () => {});",
      "xit('x', () => {});",
      "xtest('xt', () => {});",
    ].join('\n');

    expect(caseDeclarations(text, 'src/a.test.ts')).toEqual([
      { kind: 'example', name: 'runs', line: 1 },
      { kind: 'example', name: 'adds "one"', line: 3 },
      { kind: 'example', name: 'skipped', line: 4 },
      { kind: 'example', name: 'only', line: 5 },
      { kind: 'example', name: 'only test', line: 6 },
      { kind: 'example', name: 'skipped test', line: 7 },
      { kind: 'example', name: 'x', line: 8 },
      { kind: 'example', name: 'xt', line: 9 },
    ]);
  });

  it.each([
    'it(name, () => {});',
    'it(`template`, () => {});',
    "describe('group', () => {});",
    "it.each([1])('each %s', () => {});",
    "it('unterminated, () => {});",
    "const x = it('later');",
    "it('case ' + suffix, () => {});",
    "it.todo('later');",
    'prop(name, [], () => {});',
    "const x = prop('later', [], () => {});",
    "it.prop([arbitrary])('curried', () => {});",
  ])('finds no case in %s', (line) => {
    expect(caseDeclarations(line, 'src/a.test.ts')).toEqual([]);
  });

  it.each([
    {
      name: 'single-quoted wrapped name',
      text: "it(\n  'wrapped case',\n  () => {},\n);",
      expected: 'wrapped case',
    },
    {
      name: 'double-quoted wrapped name in it.effect',
      text: 'it.effect(\n  "wrapped \\"effect\\" case",\n  () => Effect.void,\n);',
      expected: 'wrapped "effect" case',
    },
    {
      name: 'wrapped name with trailing comment',
      text: "it.live(\n  'wrapped case' /* note */,\n  () => Effect.void,\n);",
      expected: 'wrapped case',
    },
    {
      name: 'wrapped name with CRLF line endings',
      text: "it.effect(\r\n  'wrapped case',\r\n  () => Effect.void,\r\n);",
      expected: 'wrapped case',
    },
    {
      name: 'wrapped name on the last line of the file',
      text: "it.effect(\n  'wrapped case'",
      expected: 'wrapped case',
    },
  ])('names a case with a $name at the call line', ({ text, expected }) => {
    expect(caseDeclarations(text, 'src/a.test.ts')).toEqual([
      { kind: 'example', name: expected, line: 1 },
    ]);
  });

  it('names a wrapped case followed by another case on a later line', () => {
    const text = [
      'it.effect(',
      "  'first wrapped case',",
      '  () => Effect.void,',
      ');',
      '',
      "it('second case', () => {});",
    ].join('\n');

    expect(caseDeclarations(text, 'src/a.test.ts')).toEqual([
      { kind: 'example', name: 'first wrapped case', line: 1 },
      { kind: 'example', name: 'second case', line: 6 },
    ]);
  });

  it.each([
    { name: 'a computed wrapped name', text: "it(\n  'case ' + suffix,\n  () => {},\n);" },
    {
      name: 'a computed wrapped name after an inline comment',
      text: "it(\n  'case ' /* note */ + suffix,\n  () => {},\n);",
    },
    {
      name: 'a computed single-line name after an inline comment',
      text: "it('case ' /* note */ + suffix, () => {});",
    },
    {
      name: 'an identifier wrapped name',
      text: 'it.effect(\n  caseName,\n  () => Effect.void,\n);',
    },
    { name: 'a template wrapped name', text: 'it(\n  `template`,\n  () => {},\n);' },
    { name: 'a blank line before the wrapped name', text: "it(\n\n  'too far',\n  () => {},\n);" },
    {
      name: 'a comment on the call line before the wrapped name',
      text: "it( // note\n  'after comment',\n  () => {},\n);",
    },
    { name: 'a call line at end of file', text: 'it.effect(' },
  ])('ignores $name', ({ text }) => {
    expect(caseDeclarations(text, 'src/a.test.ts')).toEqual([]);
  });

  it('still finds a case on the line after an incomplete call', () => {
    expect(caseDeclarations("it(\nit('second', () => {});", 'src/a.test.ts')).toEqual([
      { kind: 'example', name: 'second', line: 2 },
    ]);
  });

  it.each([
    "it.prop('case', [Schema.String], () => {});",
    "it.prop.skip('case', [Schema.String], () => {});",
    "it.prop.only('case', [Schema.String], () => {});",
    "it.skip.prop('case', [Schema.String], () => {});",
    "it.only.prop('case', [Schema.String], () => {});",
    "test.prop('case', [Schema.String], () => {});",
    "test.prop.skip('case', [Schema.String], () => {});",
    "test.prop.only('case', [Schema.String], () => {});",
    "test.skip.prop('case', [Schema.String], () => {});",
    "test.only.prop('case', [Schema.String], () => {});",
    "it.effect.prop('case', [Schema.String], () => Effect.void);",
    "it.effect.prop.skip('case', [Schema.String], () => Effect.void);",
    "it.effect.prop.only('case', [Schema.String], () => Effect.void);",
    "it.effect.skip.prop('case', [Schema.String], () => Effect.void);",
    "it.effect.only.prop('case', [Schema.String], () => Effect.void);",
    "it.live.prop('case', [Schema.String], () => Effect.void);",
    "it.live.prop.skip('case', [Schema.String], () => Effect.void);",
    "it.live.prop.only('case', [Schema.String], () => Effect.void);",
    "it.live.skip.prop('case', [Schema.String], () => Effect.void);",
    "it.live.only.prop('case', [Schema.String], () => Effect.void);",
    "it.scoped.prop('case', [Schema.String], () => Effect.void);",
    "it.scoped.prop.skip('case', [Schema.String], () => Effect.void);",
    "it.scoped.prop.only('case', [Schema.String], () => Effect.void);",
    "it.scoped.skip.prop('case', [Schema.String], () => Effect.void);",
    "it.scoped.only.prop('case', [Schema.String], () => Effect.void);",
    "it.scopedLive.prop('case', [Schema.String], () => Effect.void);",
    "it.scopedLive.prop.skip('case', [Schema.String], () => Effect.void);",
    "it.scopedLive.prop.only('case', [Schema.String], () => Effect.void);",
    "it.scopedLive.skip.prop('case', [Schema.String], () => Effect.void);",
    "it.scopedLive.only.prop('case', [Schema.String], () => Effect.void);",
  ])('names the property test case in %s', (line) => {
    expect(caseDeclarations(line, 'src/a.test.ts')).toEqual([
      { kind: 'property', name: 'case', line: 1 },
    ]);
  });

  it.each([
    "prop('case', [Schema.String], () => {});",
    "prop.skip('case', [Schema.String], () => {});",
    "prop.only('case', [Schema.String], () => {});",
    "effect.prop('case', [Schema.String], () => Effect.void);",
    "live.prop('case', [Schema.String], () => Effect.void);",
  ])('names the case in %s only in a test file or beside @effect/vitest', (line) => {
    const declared = [{ kind: 'property', name: 'case', line: 1 }];

    expect(caseDeclarations(line, 'src/a.test.ts')).toEqual(declared);
    expect(caseDeclarations(line, 'src/a.spec.tsx')).toEqual(declared);
    expect(caseDeclarations(`${line} // @effect/vitest`, 'tests/laws.ts')).toEqual(declared);
    expect(caseDeclarations(line, 'src/ui.ts')).toEqual([]);
  });

  it('names a wrapped property test case at the call line', () => {
    const text = [
      'it.effect.prop(',
      "  'wrapped property case',",
      '  [Schema.String],',
      '  () => Effect.void,',
      ');',
    ].join('\n');

    expect(caseDeclarations(text, 'src/a.test.ts')).toEqual([
      { kind: 'property', name: 'wrapped property case', line: 1 },
    ]);
  });
});
