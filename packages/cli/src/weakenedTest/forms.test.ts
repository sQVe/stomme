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
  ])('finds the suppression %s at the start of a line', (marker) => {
    expect(addedMarker(`\t${marker} rest`)).toEqual({ kind: 'suppression', marker });
  });

  it.each([
    "const marker = 'it.skip(';",
    'run(); // @ts-ignore',
    "it('runs', () => {});",
    '/* @ts-ignore */',
    'it.skip.each,',
    'it.todo("later")',
  ])('finds no marker in %s', (line) => {
    expect(addedMarker(line)).toBeUndefined();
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
    expect(caseDeclarations(line)).toEqual([{ name: 'case', line: 1 }]);
  });

  it('names a case whose arguments continue on the next line', () => {
    expect(caseDeclarations("it('first'\nit('second')")).toEqual([
      { name: 'first', line: 1 },
      { name: 'second', line: 2 },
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

    expect(caseDeclarations(text)).toEqual([
      { name: 'runs', line: 1 },
      { name: 'adds "one"', line: 3 },
      { name: 'skipped', line: 4 },
      { name: 'only', line: 5 },
      { name: 'only test', line: 6 },
      { name: 'skipped test', line: 7 },
      { name: 'x', line: 8 },
      { name: 'xt', line: 9 },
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
  ])('finds no case in %s', (line) => {
    expect(caseDeclarations(line)).toEqual([]);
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
    expect(caseDeclarations(text)).toEqual([{ name: expected, line: 1 }]);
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

    expect(caseDeclarations(text)).toEqual([
      { name: 'first wrapped case', line: 1 },
      { name: 'second case', line: 6 },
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
    expect(caseDeclarations(text)).toEqual([]);
  });

  it('still finds a case on the line after an incomplete call', () => {
    expect(caseDeclarations("it(\nit('second', () => {});")).toEqual([{ name: 'second', line: 2 }]);
  });
});
