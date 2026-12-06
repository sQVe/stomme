import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { adrIndex, completeProject } from '../tests/completeProject.ts';
import { pathsAndRules } from '../tests/pathsAndRules.ts';
import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkProject } from './checkProject.ts';

const check = (files: Readonly<Record<string, string>>) =>
  runOnDisk(
    Effect.flatMap(writeProject(files), (root) => Effect.map(checkProject(root), pathsAndRules)),
  );

it('checkProject reports nothing for a complete project', async () => {
  expect(await check(completeProject)).toEqual([]);
});

it('checkProject reports the problems of every check in one run', async () => {
  const { LICENSE: _removed, ...rest } = completeProject;

  const problems = await check({
    ...rest,
    'stomme.toml':
      'schema = 1\n\n[roles]\ncli = "src/tool"\nserver = "src/cli"\n\n[modules.gone]\npath = "src/gone.ts"\n',
    'src/tool/tool.ts': '',
    'docs/adr/0001-one.md': '# One\n',
    'LICENSE/keep': '',
  });

  expect(problems).toEqual([
    ['LICENSE', 'required-part'],
    ['docs/adr/0001-one.md', 'adr-heading'],
    ['stomme.toml', 'role-name'],
    ['stomme.toml', 'module-row-path'],
  ]);
});

it('checkProject reads the ADRs in docs/adr and nowhere else', async () => {
  const problems = await check({
    ...completeProject,
    'docs/decisions/README.md': adrIndex,
    'docs/decisions/0001-one.md': '# One\n',
  });

  expect(problems).toEqual([]);
});

it('checkProject reports a project without a stomme.toml and still runs the other checks', async () => {
  const { 'stomme.toml': _removed, ...rest } = completeProject;

  expect(await check({ ...rest, 'docs/adr/0001-one.md': '# One\n' })).toEqual([
    ['stomme.toml', 'no-stomme'],
    ['docs/adr/0001-one.md', 'adr-heading'],
  ]);
});

it('checkProject checks no role of a broken stomme.toml', async () => {
  const problems = await check({
    ...completeProject,
    'stomme.toml': 'schema = 1\nversion = "0.3.0"\n\n[roles]\nserver = "src/gone"\n',
  });

  expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
});

it.each([
  { field: 'a role path', config: '[roles]\ncli = "src/\\u0000cli"\n' },
  {
    field: 'an extra document path',
    config: '[exceptions]\nextra_docs = ["docs/\\u0000vision.md"]\n',
  },
  { field: 'a module path', config: '[modules.core]\npath = "src/\\u0000core"\n' },
  {
    field: 'a public path',
    config: '[modules.core]\npath = "src/core"\npublic = ["src/core/\\u0000models.ts"]\n',
  },
])('checkProject reports $field with a NUL byte alongside other findings', async ({ config }) => {
  const { LICENSE: _removed, ...rest } = completeProject;
  const files = { ...rest, 'stomme.toml': `schema = 1\n${config}` };

  await expect(check(files)).resolves.toEqual([
    ['stomme.toml', 'broken-installation'],
    ['LICENSE', 'required-part'],
  ]);
});
