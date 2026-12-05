import { fileURLToPath } from 'node:url';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { checkAdrs } from '../src/adr/adr.ts';
import type { Rule } from '../src/rule.ts';
import { rules } from '../src/rule.ts';
import { runOnDisk } from './runOnDisk.ts';

const failPaths = {
  'adr-duplicate-number': 'docs/adr/0001-one.md',
  'adr-file-name': 'docs/adr/0001-.md',
  'adr-heading': 'docs/adr/0001-one.md',
  'adr-index-count': 'docs/adr/README.md',
  'adr-index-entry': 'docs/adr/README.md',
  'adr-index-label': 'docs/adr/README.md',
  'adr-index-missing-file': 'docs/adr/README.md',
  'adr-retired-number': 'docs/adr/0002-two.md',
} satisfies Record<Rule, string>;

const fixture = (rule: Rule, kind: 'fail' | 'pass') =>
  fileURLToPath(new URL(`./fixtures/rules/${rule}/${kind}`, import.meta.url));

const hasIndex = (root: string) =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      return yield* fileSystem.exists(`${root}/docs/adr/README.md`);
    }),
  );

const reported = (root: string) =>
  runOnDisk(
    Effect.map(checkAdrs(root, 'docs/adr'), (problems) =>
      problems.map(({ path, rule }) => ({ path, rule })),
    ),
  );

it.each(rules)('%s is reported at its path for its fail fixture', async (rule) => {
  expect(await reported(fixture(rule, 'fail'))).toContainEqual({ path: failPaths[rule], rule });
});

it.each(rules)('%s is not reported for its pass fixture', async (rule) => {
  const root = fixture(rule, 'pass');
  const problems = await reported(root);

  expect(await hasIndex(root)).toBe(true);
  expect(problems.map((problem) => problem.rule)).not.toContain(rule);
});
