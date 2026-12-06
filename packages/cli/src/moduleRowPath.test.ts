import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';
import type { ModuleRow } from './config/configText.ts';
import { checkModuleRowPaths } from './moduleRowPath.ts';
import type { Problem } from './problem.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key }) => [path, rule, key]);

const check = (files: Readonly<Record<string, string>>, modules: readonly ModuleRow[]) =>
  runOnDisk(Effect.flatMap(writeProject(files), (root) => checkModuleRowPaths(root, modules)));

it('checkModuleRowPaths accepts file, closed, and open rows whose paths exist', async () => {
  const problems = await check(
    {
      'src/errors.ts': '',
      'src/config/config.ts': '',
      'src/config/models.ts': '',
      'src/view/view.tsx': '',
      'src/tool/tool.mts': '',
      'src/core/lesson.ts': '',
    },
    [
      { kind: 'file', name: 'errors', path: 'src/errors.ts' },
      { kind: 'closed', name: 'config', path: 'src/config', public: ['src/config/models.ts'] },
      { kind: 'closed', name: 'view', path: 'src/view', public: [] },
      { kind: 'closed', name: 'tool', path: 'src/tool', public: [] },
      { kind: 'open', name: 'core', path: 'src/core' },
    ],
  );

  expect(problems).toEqual([]);
});

it.each([
  {
    name: 'a file row whose file does not exist',
    row: { kind: 'file', name: 'gone', path: 'src/gone.ts' },
    key: 'gone:src/gone.ts',
  },
  {
    name: 'a file row whose path is a folder',
    row: { kind: 'file', name: 'folder', path: 'src/folder.ts' },
    key: 'folder:src/folder.ts',
  },
  {
    name: 'a folder row whose folder does not exist',
    row: { kind: 'open', name: 'gone', path: 'src/gone' },
    key: 'gone:src/gone',
  },
  {
    name: 'a closed folder row whose folder does not exist',
    row: { kind: 'closed', name: 'gone', path: 'src/gone', public: [] },
    key: 'gone:src/gone',
  },
  {
    name: 'a closed row with a public file that does not exist',
    row: { kind: 'closed', name: 'report', path: 'src/report', public: ['src/report/gone.ts'] },
    key: 'report:src/report/gone.ts',
  },
] satisfies { name: string; row: ModuleRow; key: string }[])(
  'checkModuleRowPaths reports $name in stomme.toml',
  async ({ row, key }) => {
    const problems = await check(
      {
        'src/folder.ts/keep': '',
        'src/config/models.ts': '',
        'src/report/report.ts': '',
      },
      [row],
    );

    expect(found(problems)).toEqual([['stomme.toml', 'module-row-path', key]]);
  },
);

it('checkModuleRowPaths reports a closed folder row without its entry file as folder-module-entry', async () => {
  const problems = await check({ 'src/config/models.ts': '' }, [
    { kind: 'closed', name: 'config', path: 'src/config', public: ['src/config/models.ts'] },
  ]);

  expect(found(problems)).toEqual([['stomme.toml', 'folder-module-entry', 'config']]);
});
