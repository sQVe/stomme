import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { adrIndex, completeProject, minimalConfigText } from '../tests/completeProject.ts';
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

it('checkProject reports a missing full-check command in stomme.toml', async () => {
  const problems = await check({ ...completeProject, 'stomme.toml': 'schema = 1\n' });

  expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
});

it.each([
  { name: 'an empty list', value: '[]' },
  { name: 'a shell string', value: '"pnpm run check"' },
  { name: 'a numeric argument', value: '["pnpm", 1]' },
  { name: 'an empty executable', value: '["", "check"]' },
  { name: 'an argument with a line feed', value: '["pnpm", "run\\ncheck"]' },
  { name: 'an argument with a carriage return', value: '["pnpm", "run\\rcheck"]' },
  { name: 'an argument with a NUL byte', value: '["pnpm", "run\\u0000check"]' },
])('checkProject reports $name as an invalid full-check command', async ({ value }) => {
  const problems = await check({
    ...completeProject,
    'stomme.toml': `schema = 1\nfull_check = ${value}\n`,
  });

  expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
});

it('checkProject reports the problems of every check in one run', async () => {
  const { LICENSE: _removed, ...rest } = completeProject;

  const problems = await check({
    ...rest,
    'stomme.toml': `${minimalConfigText}\n[roles]\ncli = "src/tool"\nserver = "src/cli"\n`,
    'src/tool/tool.ts': '',
    'docs/adr/0001-one.md': '# One\n',
    'LICENSE/keep': '',
  });

  expect(problems).toEqual([
    ['LICENSE', 'required-part'],
    ['docs/adr/0001-one.md', 'adr-heading'],
    ['src/tool', 'role-folder'],
    ['stomme.toml', 'role-name'],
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
    'stomme.toml': `${minimalConfigText}version = "0.3.0"\n\n[roles]\nserver = "src/gone"\n`,
  });

  expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
});

it.each([
  { field: 'a role path', config: '[roles]\ncli = "src/\\u0000cli"\n' },
  {
    field: 'an extra document path',
    config: '[exceptions]\nextra_docs = ["docs/\\u0000vision.md"]\n',
  },
])('checkProject reports $field with a NUL byte alongside other findings', async ({ config }) => {
  const { LICENSE: _removed, ...rest } = completeProject;
  const files = { ...rest, 'stomme.toml': `${minimalConfigText}${config}` };

  await expect(check(files)).resolves.toEqual([
    ['stomme.toml', 'broken-installation'],
    ['LICENSE', 'required-part'],
  ]);
});
