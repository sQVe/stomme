import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { minimalConfigText } from '../../tests/completeProject.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { parseConfig } from '../config/text.ts';
import type { Problem } from '../rule/problem.ts';
import type { ModuleRow } from './moduleTable.ts';
import { checkModuleRowPaths } from './rowPath.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key }) => [path, rule, key]);

const check = (files: Readonly<Record<string, string>>, modules: readonly ModuleRow[]) =>
  Effect.flatMap(writeProject(files), (root) => checkModuleRowPaths(root, modules));

it.effect('checkModuleRowPaths accepts file, closed, and open rows whose paths exist', () =>
  Effect.gen(function* () {
    const problems = yield* check(
      {
        'src/errors.ts': '',
        'src/config/config.ts': '',
        'src/config/models.ts': '',
        'src/view/view.tsx': '',
        'src/tool/tool.mts': '',
        'src/core/lesson.ts': '',
      },
      [
        { kind: 'file', name: 'errors', path: 'src/errors.ts', imports: [] },
        {
          kind: 'closed',
          name: 'config',
          path: 'src/config',
          public: [{ path: 'src/config/models.ts', written: 'src/config/models.ts' }],
          imports: [],
        },
        { kind: 'closed', name: 'view', path: 'src/view', public: [], imports: [] },
        { kind: 'closed', name: 'tool', path: 'src/tool', public: [], imports: [] },
        { kind: 'open', name: 'core', path: 'src/core', imports: [] },
      ],
    );

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a file row whose file does not exist',
    row: { kind: 'file', name: 'gone', path: 'src/gone.ts', imports: [] },
    key: 'gone:src/gone.ts',
  },
  {
    name: 'a file row whose path is a folder',
    row: { kind: 'file', name: 'folder', path: 'src/folder.ts', imports: [] },
    key: 'folder:src/folder.ts',
  },
  {
    name: 'a folder row whose folder does not exist',
    row: { kind: 'open', name: 'gone', path: 'src/gone', imports: [] },
    key: 'gone:src/gone',
  },
  {
    name: 'a closed folder row whose folder does not exist',
    row: { kind: 'closed', name: 'gone', path: 'src/gone', public: [], imports: [] },
    key: 'gone:src/gone',
  },
  {
    name: 'a closed row with a public file that does not exist',
    row: {
      kind: 'closed',
      name: 'report',
      path: 'src/report',
      public: [{ path: 'src/report/gone.ts', written: 'src/report/gone.ts' }],
      imports: [],
    },
    key: 'report:src/report/gone.ts',
  },
] satisfies { name: string; row: ModuleRow; key: string }[])(
  'checkModuleRowPaths reports $name in stomme.toml',
  ({ row, key }) =>
    Effect.gen(function* () {
      const problems = yield* check(
        {
          'src/folder.ts/keep': '',
          'src/config/models.ts': '',
          'src/report/report.ts': '',
        },
        [row],
      );

      expect(found(problems)).toEqual([['stomme.toml', 'module-row-path', key]]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkModuleRowPaths keeps the violation key for a public path to the project root', () =>
  Effect.gen(function* () {
    const parsed = parseConfig(`${minimalConfigText}
[modules.report]
path = "src/report"
public = ["./"]
`);

    expect(parsed.kind).toBe('valid');

    if (parsed.kind !== 'valid') {
      return;
    }

    const problems = yield* check({ 'src/report/report.ts': '' }, parsed.config.modules);

    expect(found(problems)).toEqual([['stomme.toml', 'module-row-path', 'report:']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkModuleRowPaths reports a closed folder row without its entry file as folder-module-entry',
  () =>
    Effect.gen(function* () {
      const problems = yield* check({ 'src/config/models.ts': '' }, [
        {
          kind: 'closed',
          name: 'config',
          path: 'src/config',
          public: [{ path: 'src/config/models.ts', written: 'src/config/models.ts' }],
          imports: [],
        },
      ]);

      expect(found(problems)).toEqual([['stomme.toml', 'folder-module-entry', 'config']]);
    }).pipe(Effect.provide(NodeServices.layer)),
);
