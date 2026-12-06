import { join } from 'node:path';

import { Effect, FileSystem, Result } from 'effect';
import { expect, it } from 'vitest';

import { linkTo, refusalOf } from '../../tests/fileTree.ts';
import { runOnDisk } from '../../tests/runOnDisk.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { readProjectRules } from './projectRulesFile.ts';

type Prepare = (root: string) => Effect.Effect<unknown, unknown, FileSystem.FileSystem>;

const ruleFile = '.opencodereview/rule.json';

const oneRule = (rule: string) =>
  JSON.stringify({ rules: [{ name: 'web', path: 'src/**', rule }] });

const read = (files: Readonly<Record<string, string>>, prepare: Prepare = () => Effect.void) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);

      yield* prepare(root);

      return yield* Effect.result(readProjectRules(root));
    }),
  );

const rulesOf = async (files: Readonly<Record<string, string>>) => {
  const result = await read(files);

  if (!Result.isSuccess(result)) {
    throw new Error('expected the project rules to be read');
  }

  return result.success;
};

const refusal = async (files: Readonly<Record<string, string>>, prepare?: Prepare) =>
  refusalOf(await read(files, prepare));

const writeBytes = (root: string, path: string, bytes: Uint8Array) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.writeFile(join(root, path), bytes);
  });

const invalidText = Buffer.concat([
  Buffer.from('{"rules":[]'),
  Uint8Array.of(0xff),
  Buffer.from('}'),
]);

it.each([
  { name: 'no .opencodereview folder', files: { 'README.md': '' } },
  { name: 'a .opencodereview folder without a rule file', files: { '.opencodereview/notes': '' } },
])('readProjectRules returns nothing for a project with $name', async ({ files }) => {
  expect(await rulesOf(files)).toBeUndefined();
});

it('readProjectRules reads the rule file', async () => {
  const text = JSON.stringify({
    rules: [{ name: 'web', path: 'src/**', rule: 'Read docs/foo.md' }],
    exclude: ['fixtures/**'],
  });

  expect(await rulesOf({ [ruleFile]: text })).toEqual({
    rules: [{ name: 'web', path: 'src/**', rule: 'Read docs/foo.md' }],
    include: [],
    exclude: ['fixtures/**'],
  });
});

it('readProjectRules reads a rule that names a file from the folder of the rule file', async () => {
  const text = JSON.stringify({
    rules: [
      { name: 'web', path: 'src/**', rule: 'review.md' },
      { name: 'docs', path: 'docs/**', rule: '../docs/review.md' },
    ],
  });

  const rules = await rulesOf({
    [ruleFile]: text,
    '.opencodereview/review.md': '# Review\n\n- Keep modules small.\n\n',
    'docs/review.md': 'Name the behavior.\n',
  });

  expect(rules?.rules).toEqual([
    { name: 'web', path: 'src/**', rule: '# Review\n\n- Keep modules small.' },
    { name: 'docs', path: 'docs/**', rule: 'Name the behavior.' },
  ]);
});

it.each(['review.MD', 'review.markdown', 'review.txt', 'review.TxT'])(
  'readProjectRules reads the rule text file %s',
  async (file) => {
    const rules = await rulesOf({
      [ruleFile]: oneRule(file),
      [`.opencodereview/${file}`]: 'From the file.\n',
    });

    expect(rules?.rules).toEqual([{ name: 'web', path: 'src/**', rule: 'From the file.' }]);
  },
);

it.each([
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
])('readProjectRules refuses $name', async ({ files, path, reason }) => {
  expect(await refusal(files)).toEqual({ reason, path });
});

it('readProjectRules refuses a rule file that is a symbolic link', async () => {
  const files = { 'outside/rule.json': '{"rules":[]}', '.opencodereview/keep': '' };
  const found = await refusal(files, (root) => linkTo(root, 'outside/rule.json', ruleFile));

  expect(found).toEqual({ reason: 'symbolic-link', path: ruleFile });
});

it('readProjectRules refuses a .opencodereview folder that is a symbolic link', async () => {
  const files = { [`outside/rule.json`]: oneRule('Outside marker') };
  const found = await refusal(files, (root) => linkTo(root, 'outside', '.opencodereview'));

  expect(found).toEqual({ reason: 'symbolic-link', path: '.opencodereview' });
});

it('readProjectRules refuses a rule text file reached through a symbolic link', async () => {
  const files = { [ruleFile]: oneRule('shared/team.md'), 'outside/team.md': 'Outside marker\n' };

  const found = await refusal(files, (root) => linkTo(root, 'outside', '.opencodereview/shared'));

  expect(found).toEqual({ reason: 'symbolic-link', path: '.opencodereview/shared' });
});

it('readProjectRules refuses a rule text file that is a symbolic link', async () => {
  const files = { [ruleFile]: oneRule('team.md'), 'outside/team.md': 'Outside marker\n' };

  const found = await refusal(files, (root) =>
    linkTo(root, 'outside/team.md', '.opencodereview/team.md'),
  );

  expect(found).toEqual({ reason: 'symbolic-link', path: '.opencodereview/team.md' });
});

it.each([
  { name: 'the rule file', files: {}, path: ruleFile },
  {
    name: 'a rule text file',
    files: { [ruleFile]: oneRule('review.md') },
    path: '.opencodereview/review.md',
  },
])('readProjectRules refuses $name that is not UTF-8', async ({ files, path }) => {
  const found = await refusal({ '.opencodereview/keep': '', ...files }, (root) =>
    writeBytes(root, path, invalidText),
  );

  expect(found).toEqual({ reason: 'not-text', path });
});

it('readProjectRules refuses a generated guide as a rule text file', async () => {
  const found = await refusal({
    [ruleFile]: oneRule('../docs/stomme/ocr-rules/web.md'),
    'docs/stomme/ocr-rules/web.md': 'Generated rules.\n',
  });

  expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
});

it('readProjectRules refuses a generated guide with differently cased folders', async () => {
  const path = 'DOCS/STOMME/ocr-rules/web.md';

  const found = await refusal({
    [ruleFile]: oneRule(`../${path}`),
    [path]: 'Generated rules.\n',
  });

  expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
});

it.each(['AGENTS.md', 'agents.MD'])(
  'readProjectRules refuses the managed instructions file spelled %s as rule text',
  async (path) => {
    const found = await refusal({
      [ruleFile]: oneRule(`../${path}`),
      [path]: '# Instructions\n',
    });

    expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
  },
);

it('readProjectRules refuses a backslash in a rule text path', async () => {
  const found = await refusal({ [ruleFile]: oneRule(String.raw`..\..\secret.md`) });

  expect(found).toEqual({ reason: 'ocr-rules', path: ruleFile });
});
