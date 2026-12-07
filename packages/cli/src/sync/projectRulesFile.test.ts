import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Result } from 'effect';

import { linkTo, refusalOf } from '../../tests/fileTree.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { readProjectRules } from './projectRulesFile.ts';

type Prepare = (root: string) => Effect.Effect<unknown, unknown, FileSystem.FileSystem>;

const ruleFile = '.opencodereview/rule.json';

const oneRule = (rule: string) =>
  JSON.stringify({ rules: [{ name: 'web', path: 'src/**', rule }] });

const read = Effect.fn('read')(function* (
  files: Readonly<Record<string, string>>,
  prepare: Prepare = () => Effect.void,
) {
  const root = yield* writeProject(files);

  yield* prepare(root);

  return yield* Effect.result(readProjectRules(root));
});

const rulesOf = Effect.fn('rulesOf')(function* (files: Readonly<Record<string, string>>) {
  const result = yield* read(files);

  if (!Result.isSuccess(result)) {
    throw new Error('expected the project rules to be read');
  }

  return result.success;
});

const refusal = Effect.fn('refusal')(function* (
  files: Readonly<Record<string, string>>,
  prepare?: Prepare,
) {
  return refusalOf(yield* read(files, prepare));
});

const writeBytes = Effect.fn('writeBytes')(function* (
  root: string,
  path: string,
  bytes: Uint8Array,
) {
  const fileSystem = yield* FileSystem.FileSystem;

  yield* fileSystem.writeFile(join(root, path), bytes);
});

const invalidText = Buffer.concat([
  Buffer.from('{"rules":[]'),
  Uint8Array.of(0xff),
  Buffer.from('}'),
]);

it.effect.each([
  { name: 'no .opencodereview folder', files: { 'README.md': '' } },
  { name: 'a .opencodereview folder without a rule file', files: { '.opencodereview/notes': '' } },
])('readProjectRules returns nothing for a project with $name', ({ files }) =>
  Effect.gen(function* () {
    const result = yield* rulesOf(files);

    expect(result).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules reads the rule file', () =>
  Effect.gen(function* () {
    const text = JSON.stringify({
      rules: [{ name: 'web', path: 'src/**', rule: 'Read docs/foo.md' }],
      exclude: ['fixtures/**'],
    });

    const result = yield* rulesOf({ [ruleFile]: text });

    expect(result).toEqual({
      rules: [{ name: 'web', path: 'src/**', rule: 'Read docs/foo.md' }],
      include: [],
      exclude: ['fixtures/**'],
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules reads a rule that names a file from the folder of the rule file', () =>
  Effect.gen(function* () {
    const text = JSON.stringify({
      rules: [
        { name: 'web', path: 'src/**', rule: 'review.md' },
        { name: 'docs', path: 'docs/**', rule: '../docs/review.md' },
      ],
    });

    const rules = yield* rulesOf({
      [ruleFile]: text,
      '.opencodereview/review.md': '# Review\n\n- Keep modules small.\n\n',
      'docs/review.md': 'Name the behavior.\n',
    });

    expect(rules?.rules).toEqual([
      { name: 'web', path: 'src/**', rule: '# Review\n\n- Keep modules small.' },
      { name: 'docs', path: 'docs/**', rule: 'Name the behavior.' },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules rebases links from a project rule text file', () =>
  Effect.gen(function* () {
    const rules = yield* rulesOf({
      [ruleFile]: oneRule('rules/review.md'),
      '.opencodereview/rules/review.md': '[Policy](./policy.md#naming)\n',
      '.opencodereview/rules/policy.md': '# Naming\n',
    });

    expect(rules?.rules).toEqual([
      {
        name: 'web',
        path: 'src/**',
        rule: '[Policy](../../../.opencodereview/rules/policy.md#naming)',
      },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['review.MD', 'review.markdown', 'review.txt', 'review.TxT'])(
  'readProjectRules reads the rule text file %s',
  (file) =>
    Effect.gen(function* () {
      const rules = yield* rulesOf({
        [ruleFile]: oneRule(file),
        [`.opencodereview/${file}`]: 'From the file.\n',
      });

      expect(rules?.rules).toEqual([{ name: 'web', path: 'src/**', rule: 'From the file.' }]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a rule file that is not JSON',
    files: { [ruleFile]: '{' },
    path: ruleFile,
    reason: 'ocr-rules',
  },
  {
    name: 'a rule file with a key it does not know',
    files: { [ruleFile]: '{"model":"x"}' },
    path: ruleFile,
    reason: 'ocr-rules',
  },
  {
    name: 'a folder as the rule file',
    files: { [`${ruleFile}/keep`]: '' },
    path: ruleFile,
    reason: 'not-a-file',
  },
  {
    name: 'a file as the .opencodereview folder',
    files: { '.opencodereview': '' },
    path: '.opencodereview',
    reason: 'not-a-folder',
  },
  {
    name: 'a rule text file that does not exist',
    files: { [ruleFile]: oneRule('review.md') },
    path: '.opencodereview/review.md',
    reason: 'ocr-rules',
  },
  {
    name: 'a rule text file that is a folder',
    files: { [ruleFile]: oneRule('review.md'), '.opencodereview/review.md/keep': '' },
    path: '.opencodereview/review.md',
    reason: 'not-a-file',
  },
  ...['../../review.md', '/review.md', 'docs/../../../review.md'].map((file) => ({
    name: `the rule text file ${file} outside the project`,
    files: { [ruleFile]: oneRule(file) },
    path: ruleFile,
    reason: 'ocr-rules',
  })),
])('readProjectRules refuses $name', ({ files, path, reason }) =>
  Effect.gen(function* () {
    const result = yield* refusal(files);

    expect(result).toEqual({ reason, path });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a rule file that is a symbolic link', () =>
  Effect.gen(function* () {
    const files = { 'outside/rule.json': '{"rules":[]}', '.opencodereview/keep': '' };
    const found = yield* refusal(files, (root) => linkTo(root, 'outside/rule.json', ruleFile));

    expect(found).toEqual({ reason: 'symbolic-link', path: ruleFile });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a .opencodereview folder that is a symbolic link', () =>
  Effect.gen(function* () {
    const files = { [`outside/rule.json`]: oneRule('Outside marker') };
    const found = yield* refusal(files, (root) => linkTo(root, 'outside', '.opencodereview'));

    expect(found).toEqual({ reason: 'symbolic-link', path: '.opencodereview' });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a rule text file reached through a symbolic link', () =>
  Effect.gen(function* () {
    const files = { [ruleFile]: oneRule('shared/team.md'), 'outside/team.md': 'Outside marker\n' };

    const found = yield* refusal(files, (root) =>
      linkTo(root, 'outside', '.opencodereview/shared'),
    );

    expect(found).toEqual({ reason: 'symbolic-link', path: '.opencodereview/shared' });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a rule text file that is a symbolic link', () =>
  Effect.gen(function* () {
    const files = { [ruleFile]: oneRule('team.md'), 'outside/team.md': 'Outside marker\n' };

    const found = yield* refusal(files, (root) =>
      linkTo(root, 'outside/team.md', '.opencodereview/team.md'),
    );

    expect(found).toEqual({ reason: 'symbolic-link', path: '.opencodereview/team.md' });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'the rule file', files: {}, path: ruleFile },
  {
    name: 'a rule text file',
    files: { [ruleFile]: oneRule('review.md') },
    path: '.opencodereview/review.md',
  },
])('readProjectRules refuses $name that is not UTF-8', ({ files, path }) =>
  Effect.gen(function* () {
    const found = yield* refusal({ '.opencodereview/keep': '', ...files }, (root) =>
      writeBytes(root, path, invalidText),
    );

    expect(found).toEqual({ reason: 'not-text', path });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a generated guide as a rule text file', () =>
  Effect.gen(function* () {
    const found = yield* refusal({
      [ruleFile]: oneRule('../docs/stomme/ocr-rules/web.md'),
      'docs/stomme/ocr-rules/web.md': 'Generated rules.\n',
    });

    expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a generated guide with differently cased folders', () =>
  Effect.gen(function* () {
    const path = 'DOCS/STOMME/ocr-rules/web.md';

    const found = yield* refusal({
      [ruleFile]: oneRule(`../${path}`),
      [path]: 'Generated rules.\n',
    });

    expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['AGENTS.md', 'agents.MD'])(
  'readProjectRules refuses the managed instructions file spelled %s as rule text',
  (path) =>
    Effect.gen(function* () {
      const found = yield* refusal({
        [ruleFile]: oneRule(`../${path}`),
        [path]: '# Instructions\n',
      });

      expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readProjectRules refuses a backslash in a rule text path', () =>
  Effect.gen(function* () {
    const found = yield* refusal({ [ruleFile]: oneRule(String.raw`..\..\secret.md`) });

    expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
  }).pipe(Effect.provide(NodeServices.layer)),
);
