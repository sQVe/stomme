import { describe, expect, it } from 'vitest';

import type { Problem } from '../rule/problem.ts';
import {
  catchAllNameProblems,
  classCandidates,
  exportsOwnClass,
  fileCaseProblems,
  entryOutsideProblems,
  folderNounProblems,
  indexFileProblems,
  testFileNameProblems,
} from './problems.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key }) => [path, rule, key]);

describe('folderNounProblems', () => {
  it.each(['ts', 'tsx', 'mts', 'cts'])(
    'reports a .%s file that repeats its folder name before a capital',
    (extension) => {
      const path = `src/horse/horseSaddle.${extension}`;
      const problems = folderNounProblems(['src/horse/horse.ts', path]);

      expect(found(problems)).toEqual([[path, 'folder-noun-repeat', `horseSaddle.${extension}`]]);
    },
  );

  it.each([
    { name: 'the entry file', file: 'src/horse/horse.ts' },
    { name: 'a name without the folder noun', file: 'src/horse/saddle.ts' },
    { name: 'a longer word that starts with the noun', file: 'src/horse/horseshoe.ts' },
    { name: 'a capitalized component', file: 'src/help/HelpScreen.tsx' },
    { name: 'an owner behavior test', file: 'src/horse/horseSaddle.test.ts' },
    { name: 'a fixture file', file: 'src/horse/horseSaddle.fixture.ts' },
    { name: 'a helper in a tests folder', file: 'tests/tests/testsHelper.ts' },
    { name: 'a file at the root', file: 'rootFile.ts' },
  ])('accepts $name', ({ file }) => {
    expect(folderNounProblems([file])).toEqual([]);
  });
});

describe('entryOutsideProblems', () => {
  it('reports a file beside its folder when the folder has no entry file', () => {
    const problems = entryOutsideProblems(['src/host.ts', 'src/host/timing.ts']);

    expect(found(problems)).toEqual([['src/host.ts', 'entry-outside-folder', 'host.ts']]);
  });

  it.each([
    { name: 'a folder with its own entry', files: ['src/cli.ts', 'src/cli/cli.tsx'] },
    {
      name: 'a folder whose entry is JavaScript',
      files: ['src/host.ts', 'src/host/host.js', 'src/host/timing.ts'],
    },
    { name: 'a folder with only tests', files: ['src/host.ts', 'src/host/host.test.ts'] },
    { name: 'a folder with only nested folders', files: ['src/host.ts', 'src/host/a/a.ts'] },
    { name: 'a test beside the folder', files: ['src/host.test.ts', 'src/host/timing.ts'] },
    { name: 'a file with another name', files: ['src/guest.ts', 'src/host/timing.ts'] },
  ])('accepts $name', ({ files }) => {
    expect(entryOutsideProblems(files)).toEqual([]);
  });
});

describe('indexFileProblems', () => {
  it.each(['src/kit/index.ts', 'src/index.tsx', 'src/index.mts', 'src/index.cts'])(
    'reports %s',
    (path) => {
      const name = path.split('/').at(-1);

      expect(found(indexFileProblems([path]))).toEqual([[path, 'no-index-file', name]]);
    },
  );

  it.each(['src/indexes.ts', 'src/index.test.ts', 'src/index.md'])('accepts %s', (path) => {
    expect(indexFileProblems([path])).toEqual([]);
  });
});

describe('testFileNameProblems', () => {
  it.each(['ts', 'tsx', 'mts', 'cts'])(
    'reports a .test.%s whose owner is not beside it',
    (extension) => {
      const name = `missing.test.${extension}`;
      const problems = testFileNameProblems(['src/report.ts', `src/${name}`]);

      expect(found(problems)).toEqual([[`src/${name}`, 'test-file-name', name]]);
    },
  );

  it.each([
    { name: 'a test named after its owner', files: ['src/report.ts', 'src/report.test.ts'] },
    { name: 'a behavior test', files: ['src/report.ts', 'src/reportIncomplete.test.ts'] },
    { name: 'a component test', files: ['src/List.tsx', 'src/List.test.tsx'] },
    { name: 'an owner of another type', files: ['src/preview.sh', 'src/previewShell.test.ts'] },
    {
      name: 'an integration test',
      files: ['src/report.ts', 'src/report.integration.test.ts'],
    },
    { name: 'a test in a tests folder', files: ['tests/flow.test.ts'] },
  ])('accepts $name', ({ files }) => {
    expect(testFileNameProblems(files)).toEqual([]);
  });

  it.each([
    { name: 'a lower-case continuation', files: ['src/report.ts', 'src/reporting.test.ts'] },
    { name: 'another test as owner', files: ['src/report.test.ts', 'src/reportX.test.ts'] },
    { name: 'a .test.mts as owner', files: ['src/report.test.mts', 'src/reportX.test.ts'] },
    { name: 'a fixture as the only owner', files: ['src/report.fixture.ts', 'src/report.test.ts'] },
    { name: 'an owner in another folder', files: ['lib/report.ts', 'src/report.test.ts'] },
    { name: 'a dotfile as the only owner', files: ['src/.DS_Store', 'src/List.test.ts'] },
  ])('reports $name', ({ files }) => {
    const rules = testFileNameProblems(files).map(({ rule }) => rule);

    expect(rules).toContain('test-file-name');
  });
});

describe('catchAllNameProblems', () => {
  it.each(['shared', 'utils', 'helpers', 'common', 'types'])('reports a file named %s', (name) => {
    const path = `src/${name}.ts`;

    expect(found(catchAllNameProblems([path]))).toEqual([
      [path, 'typescript-catch-all-name', `${name}.ts`],
    ]);
  });

  it('reports a test of a catch-all file', () => {
    const problems = catchAllNameProblems(['src/report/utils.test.ts']);

    expect(found(problems)).toEqual([
      ['src/report/utils.test.ts', 'typescript-catch-all-name', 'utils.test.ts'],
    ]);
  });

  it('reports each catch-all folder that holds a TypeScript file once', () => {
    const problems = catchAllNameProblems([
      'src/shared/common/date.ts',
      'src/shared/common/time.ts',
    ]);

    expect(found(problems)).toEqual([
      ['src/shared', 'typescript-catch-all-name', 'shared'],
      ['src/shared/common', 'typescript-catch-all-name', 'common'],
    ]);
  });

  it.each([
    { name: 'a name that starts with a catch-all', files: ['src/typesOf.ts'] },
    { name: 'a declaration file', files: ['src/types.d.ts'] },
    { name: 'a file of another language', files: ['src/utils.js'] },
    { name: 'a catch-all folder without TypeScript', files: ['docs/shared/coding.md'] },
    { name: 'a catch-all word with a capital', files: ['src/Types.ts'] },
  ])('accepts $name', ({ files }) => {
    expect(catchAllNameProblems(files)).toEqual([]);
  });
});

describe('fileCaseProblems', () => {
  const noClasses = new Set<string>();
  const noComponentExtensions = new Set<string>();
  const tsxComponents = new Set(['.tsx']);
  const tsComponents = new Set(['.ts']);

  it.each(['Report.ts', 'bad_name.ts', 'bad-name.ts', 'BAD.mts', 'List.tsx'])(
    'reports %s that exports no class',
    (name) => {
      const path = `src/${name}`;

      expect(found(fileCaseProblems([path], noClasses, noComponentExtensions))).toEqual([
        [path, 'typescript-file-case', name],
      ]);
    },
  );

  it('reports a test of a .tsx file outside a component layer', () => {
    const files = ['src/List.tsx', 'src/List.test.ts'];

    const paths = fileCaseProblems(files, noClasses, noComponentExtensions).map(({ path }) => path);

    expect(paths).toEqual(files);
  });

  it('reports a test whose only PascalCase owner is a support file', () => {
    const files = ['src/Report.fixture.ts', 'src/Report.test.ts'];
    const classes = new Set(['src/Report.fixture.ts']);

    const paths = fileCaseProblems(files, classes, noComponentExtensions).map(({ path }) => path);

    expect(paths).toEqual(['src/Report.test.ts']);
  });

  it.each([
    { name: 'a camelCase file', files: ['src/reportCard.ts'], classes: [] },
    { name: 'a camelCase file with digits', files: ['src/base64.ts'], classes: [] },
    { name: 'a config file', files: ['vite.config.ts'], classes: [] },
    { name: 'a declaration file', files: ['src/Env.d.ts'], classes: [] },
    { name: 'a file of another language', files: ['src/Bad_Name.js'], classes: [] },
    { name: 'a PascalCase class file', files: ['src/Report.ts'], classes: ['src/Report.ts'] },
    {
      name: 'a test of a PascalCase class file',
      files: ['src/Report.ts', 'src/Report.test.ts'],
      classes: ['src/Report.ts'],
    },
    {
      name: 'a behavior test of a PascalCase class file',
      files: ['src/Report.ts', 'src/ReportTotals.test.ts'],
      classes: ['src/Report.ts'],
    },
  ])('accepts $name', ({ files, classes }) => {
    expect(fileCaseProblems(files, new Set(classes), noComponentExtensions)).toEqual([]);
  });

  it('reports a PascalCase test whose owner exports no class', () => {
    const problems = fileCaseProblems(
      ['src/Report.ts', 'src/Report.test.ts'],
      noClasses,
      noComponentExtensions,
    );

    expect(found(problems)).toEqual([
      ['src/Report.ts', 'typescript-file-case', 'Report.ts'],
      ['src/Report.test.ts', 'typescript-file-case', 'Report.test.ts'],
    ]);
  });

  it.each([
    { name: 'another stem', files: ['src/Ledger.ts', 'src/Report.test.ts'] },
    { name: 'another folder', files: ['lib/Report.ts', 'src/Report.test.ts'] },
  ])('reports a PascalCase test whose class file has $name', ({ files }) => {
    const problems = fileCaseProblems(files, new Set([files[0] ?? '']), noComponentExtensions);

    expect(found(problems)).toEqual([
      ['src/Report.test.ts', 'typescript-file-case', 'Report.test.ts'],
    ]);
  });

  it('accepts a PascalCase .tsx file and its test when a layer names components', () => {
    const problems = fileCaseProblems(
      ['src/List.tsx', 'src/List.test.tsx'],
      noClasses,
      tsxComponents,
    );

    expect(problems).toEqual([]);
  });

  it('accepts a test without JSX of a component when a layer names components', () => {
    const problems = fileCaseProblems(
      ['src/List.tsx', 'src/List.test.ts'],
      noClasses,
      tsxComponents,
    );

    expect(problems).toEqual([]);
  });

  it('reports a PascalCase test whose only .tsx file beside it is a fixture', () => {
    const files = ['tests/Card.fixture.tsx', 'tests/Card.test.ts'];

    expect(found(fileCaseProblems(files, noClasses, tsxComponents))).toEqual([
      ['tests/Card.fixture.tsx', 'typescript-file-case', 'Card.fixture.tsx'],
      ['tests/Card.test.ts', 'typescript-file-case', 'Card.test.ts'],
    ]);
  });

  it('reports invalid .tsx names and accepts camelCase .tsx files when a layer names .tsx components', () => {
    const files = [
      'src/bad_file-name.tsx',
      'src/Missing.test.tsx',
      'src/renderHelper.tsx',
      'src/Button.tsx',
    ];

    expect(found(fileCaseProblems(files, noClasses, tsxComponents))).toEqual([
      ['src/bad_file-name.tsx', 'typescript-file-case', 'bad_file-name.tsx'],
      ['src/Missing.test.tsx', 'typescript-file-case', 'Missing.test.tsx'],
    ]);
  });

  it('still reports a PascalCase .ts file when a layer names components', () => {
    const problems = fileCaseProblems(['src/Report.ts'], noClasses, tsxComponents);

    expect(found(problems)).toEqual([['src/Report.ts', 'typescript-file-case', 'Report.ts']]);
  });

  it('accepts a PascalCase .ts file and its tests when a layer names .ts components', () => {
    const files = ['src/NoteEditor.ts', 'src/NoteEditor.test.ts', 'src/NoteEditorSave.test.ts'];

    expect(fileCaseProblems(files, noClasses, tsComponents)).toEqual([]);
  });

  it('still reports non-component and invalid .ts files when a layer names .ts components', () => {
    const files = ['src/bad_name.ts', 'src/Missing.test.ts', 'src/Card.fixture.ts', 'src/List.tsx'];

    expect(found(fileCaseProblems(files, noClasses, tsComponents))).toEqual([
      ['src/bad_name.ts', 'typescript-file-case', 'bad_name.ts'],
      ['src/Missing.test.ts', 'typescript-file-case', 'Missing.test.ts'],
      ['src/Card.fixture.ts', 'typescript-file-case', 'Card.fixture.ts'],
      ['src/List.tsx', 'typescript-file-case', 'List.tsx'],
    ]);
  });
});

describe('classCandidates', () => {
  const noComponentExtensions = new Set<string>();
  const tsxComponents = new Set(['.tsx']);
  const tsComponents = new Set(['.ts']);

  it('lists the PascalCase TypeScript files that are not tests', () => {
    const files = [
      'src/Report.ts',
      'src/Report.test.ts',
      'src/report.ts',
      'src/Env.d.ts',
      'src/A.js',
    ];

    expect(classCandidates(files, noComponentExtensions)).toEqual(['src/Report.ts']);
  });

  it('leaves out .tsx files when a layer names components', () => {
    expect(classCandidates(['src/Button.tsx', 'src/Report.ts'], tsxComponents)).toEqual([
      'src/Report.ts',
    ]);
  });

  it('leaves out .ts component files when a layer names .ts components', () => {
    expect(classCandidates(['src/NoteEditor.ts', 'src/List.tsx'], tsComponents)).toEqual([
      'src/List.tsx',
    ]);
  });
});

describe('exportsOwnClass', () => {
  it.each([
    'export class Report {}',
    'export default class Report extends Base {}',
    'export abstract class Report {}',
    'export default abstract class Report {}',
    'export class\nReport {}',
  ])('accepts %s in Report.ts', (text) => {
    expect(exportsOwnClass('src/Report.ts', text)).toBe(true);
  });

  it.each([
    'class Report {}',
    'export class ReportCard {}',
    'export class Report$ {}',
    'export const Report = 1;',
    'export class Ledger {}',
  ])('rejects %s in Report.ts', (text) => {
    expect(exportsOwnClass('src/Report.ts', text)).toBe(false);
  });
});
