import { describe, expect, it } from 'vitest';

import { addedLines, changedPaths } from './changes.ts';

describe('changedPaths', () => {
  it('keeps a renamed file with its base and current path', () => {
    const output = ['M', 'src/a.test.ts', 'R087', 'src/old.test.ts', 'src/new.test.ts', ''].join(
      '\0',
    );

    expect(changedPaths(output)).toEqual([
      { base: 'src/a.test.ts', current: 'src/a.test.ts' },
      { base: 'src/old.test.ts', current: 'src/new.test.ts' },
    ]);
  });

  it('keeps the base of a test renamed to a file it does not check', () => {
    const output = ['R100', 'src/a.test.ts', 'src/a.test.md', ''].join('\0');

    expect(changedPaths(output)).toEqual([{ base: 'src/a.test.ts', current: 'src/a.test.ts' }]);
  });

  it('compares a file renamed out of a folder it skips as added', () => {
    const output = ['R100', 'fixtures/a.test.ts', 'src/a.test.ts', ''].join('\0');

    expect(changedPaths(output)).toEqual([{ base: 'src/a.test.ts', current: 'src/a.test.ts' }]);
  });

  it.each([
    'src/types.d.ts',
    'src/types.d.mts',
    'src/readme.md',
    'node_modules/pkg/a.test.ts',
    'tests/fixtures/a.test.ts',
    '.hidden/a.test.ts',
    'vendor/lib/a.ts',
  ])('leaves out %s', (path) => {
    expect(changedPaths(['M', path, ''].join('\0'))).toEqual([]);
  });

  it.each(['src/a.ts', 'src/A.tsx', 'src/a.test.mts', 'src/a.test.cts'])('keeps %s', (path) => {
    expect(changedPaths(['A', path, ''].join('\0'))).toEqual([{ base: path, current: path }]);
  });
});

describe('addedLines', () => {
  it('numbers the added lines from each hunk start', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,0 +2,2 @@',
      '+one',
      '++two',
      '@@ -5 +7 @@ context',
      '-gone',
      '+three',
    ].join('\n');

    expect(addedLines(diff)).toEqual([
      { line: 2, text: 'one' },
      { line: 3, text: '+two' },
      { line: 7, text: 'three' },
    ]);
  });

  it('reads no line before the first hunk', () => {
    expect(addedLines('+++ b/src/a.ts\n+stray\n')).toEqual([]);
  });
});
