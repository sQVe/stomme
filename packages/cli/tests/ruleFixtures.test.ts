import { fileURLToPath } from 'node:url';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { checkAdrs } from '../src/adr/adr.ts';
import { rules } from '../src/rule.ts';
import type { Rule } from '../src/rule.ts';
import { runOnDisk } from './runOnDisk.ts';

const fixture = (rule: Rule, kind: 'fail' | 'pass') =>
  fileURLToPath(new URL(`./fixtures/rules/${rule}/${kind}`, import.meta.url));

const hasFixture = (root: string) =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      return yield* fileSystem.exists(root);
    }),
  );

const reportedRules = (root: string) =>
  runOnDisk(
    Effect.map(checkAdrs(root, 'docs/adr'), (problems) => problems.map((problem) => problem.rule)),
  );

it.each(rules)('%s is reported for its fail fixture', async (rule) => {
  expect(await reportedRules(fixture(rule, 'fail'))).toContain(rule);
});

it.each(rules)('%s is not reported for its pass fixture', async (rule) => {
  const root = fixture(rule, 'pass');

  expect(await hasFixture(root)).toBe(true);
  expect(await reportedRules(root)).not.toContain(rule);
});
