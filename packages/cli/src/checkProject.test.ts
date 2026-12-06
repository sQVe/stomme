import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { adrIndex, completeProject, minimalConfigText } from '../tests/completeProject.ts';
import { pathsAndRules } from '../tests/pathsAndRules.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkProject } from './checkProject.ts';

const check = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => Effect.map(checkProject(root), pathsAndRules));

it.effect('checkProject reports nothing for a complete project', () =>
  Effect.gen(function* () {
    const problems = yield* check(completeProject);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject reports a missing full-check command in stomme.toml', () =>
  Effect.gen(function* () {
    const problems = yield* check({ ...completeProject, 'stomme.toml': 'schema = 1\n' });

    expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'an empty list', value: '[]' },
  { name: 'a shell string', value: '"pnpm run check"' },
  { name: 'a numeric argument', value: '["pnpm", 1]' },
  { name: 'an empty executable', value: '["", "check"]' },
  { name: 'an argument with a line feed', value: '["pnpm", "run\\ncheck"]' },
  { name: 'an argument with a carriage return', value: '["pnpm", "run\\rcheck"]' },
  { name: 'an argument with a NUL byte', value: '["pnpm", "run\\u0000check"]' },
])('checkProject reports $name as an invalid full-check command', ({ value }) =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'stomme.toml': `schema = 1\nfull_check = ${value}\n`,
    });

    expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject reports the problems of every check in one run', () =>
  Effect.gen(function* () {
    const { LICENSE: _removed, ...rest } = completeProject;

    const problems = yield* check({
      ...rest,
      'stomme.toml': `${minimalConfigText}\n[roles]\ncli = "src/tool"\nserver = "src/cli"\n\n[modules.gone]\npath = "src/gone.ts"\n`,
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
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject reads the ADRs in docs/adr and nowhere else', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'docs/decisions/README.md': adrIndex,
      'docs/decisions/0001-one.md': '# One\n',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkProject reports a project without a stomme.toml and still runs the other checks',
  () =>
    Effect.gen(function* () {
      const { 'stomme.toml': _removed, ...rest } = completeProject;
      const problems = yield* check({ ...rest, 'docs/adr/0001-one.md': '# One\n' });

      expect(problems).toEqual([
        ['stomme.toml', 'no-stomme'],
        ['docs/adr/0001-one.md', 'adr-heading'],
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject checks no role of a broken stomme.toml', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'stomme.toml': `${minimalConfigText}version = "0.3.0"\n\n[roles]\nserver = "src/gone"\n`,
    });

    expect(problems).toEqual([['stomme.toml', 'broken-installation']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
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
])('checkProject reports $field with a NUL byte alongside other findings', ({ config }) =>
  Effect.gen(function* () {
    const { LICENSE: _removed, ...rest } = completeProject;
    const files = { ...rest, 'stomme.toml': `${minimalConfigText}${config}` };
    const problems = yield* check(files);

    expect(problems).toEqual([
      ['stomme.toml', 'broken-installation'],
      ['LICENSE', 'required-part'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
