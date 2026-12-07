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
});
