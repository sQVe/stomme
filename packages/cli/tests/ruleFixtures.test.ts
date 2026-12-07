import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { checkProject } from '../src/checkProject.ts';
import { pathKind } from '../src/pathKind.ts';
import { ruleFixtures, ruleIds, rules } from '../src/rule.ts';
import type { CheckedRule, Rule } from '../src/rule.ts';
import { targetBranch } from '../src/targetBranch.ts';
import { fixtureRelease } from './fixtureRelease.ts';
import { fixtureRepository } from './fixtureRepository.ts';
import { pathsAndRules } from './pathsAndRules.ts';
import { repositoryRoot } from './repositoryRoot.ts';

type Applies = (typeof rules)[CheckedRule]['applies'];

const isChecked = (rule: Rule): rule is CheckedRule => rules[rule].enforcement.kind === 'enforced';

const checkedRules = ruleIds.filter((rule) => isChecked(rule));

const failPaths = {
  'no-stomme': 'stomme.toml',
  'broken-installation': 'stomme.toml',
  'role-name': 'stomme.toml',
  'role-path': 'stomme.toml',
  'module-row-path': 'stomme.toml',
  'folder-module-entry': 'stomme.toml',
  'required-part': 'LICENSE',
  'synced-files': 'docs/stomme/shared/coding.md',
  'agents-block': 'AGENTS.md',
  'package-pin': 'package.json',
  'workflow-pin': '.github/workflows/calls.yml',
  'adr-duplicate-number': 'docs/adr/0001-one.md',
  'adr-file-name': 'docs/adr/0001-.md',
  'adr-heading': 'docs/adr/0001-one.md',
  'adr-index-count': 'docs/adr/README.md',
  'adr-index-entry': 'docs/adr/README.md',
  'adr-index-label': 'docs/adr/README.md',
  'adr-index-missing-file': 'docs/adr/README.md',
  'adr-retired-number': 'docs/adr/0002-two.md',
  'folder-noun-repeat': 'src/horse/horseSaddle.ts',
  'entry-outside-folder': 'src/host.ts',
  'no-index-file': 'src/index.ts',
  'test-file-name': 'src/missing.test.ts',
  'typescript-catch-all-name': 'src/helpers.ts',
  'typescript-file-case': 'src/BadName.ts',
  'violation-stale': 'stomme.toml',
  'violation-growth': 'stomme.toml',
  'layer-declared': 'package.json',
} satisfies Record<CheckedRule, string>;

// A pass fixture proves nothing when the rule does not apply to it, so each condition a checked
// rule applies under names the rules that tell the fixture does not meet it.
const rulesThatRuleOut = {
  always: [],
  '`stomme.toml` exists': ['no-stomme'],
  '`stomme.toml` is valid': ['no-stomme', 'broken-installation'],
  '`stomme.toml` is valid and has entries': ['no-stomme', 'broken-installation'],
  'the project uses a framework that has a layer': ['no-stomme', 'broken-installation'],
  '`stomme.toml` is valid and `AGENTS.md` exists': ['no-stomme', 'broken-installation'],
  '`docs/adr/README.md` exists': [],
  'the root `package.json` exists': [],
} satisfies Record<Applies, readonly Rule[]>;

// The file a rule needs before it applies, which its pass fixture must hold.
const neededFiles: Partial<Record<Applies, string>> = {
  '`stomme.toml` is valid and `AGENTS.md` exists': 'AGENTS.md',
  '`docs/adr/README.md` exists': 'docs/adr/README.md',
  'the root `package.json` exists': 'package.json',
};

// Text a pass fixture must hold for its rule to apply, where the needed file alone does not show it.
const neededTexts: Partial<Record<CheckedRule, readonly [file: string, text: string]>> = {
  'violation-growth': ['stomme.toml', '[[violations]]'],
  'layer-declared': ['package.json', '"react"'],
};

const fixture = (rule: Rule, kind: 'fail' | 'pass') =>
  join(repositoryRoot, ruleFixtures(rule), kind);

const target = targetBranch(undefined, undefined);

const checkFixture = Effect.fn('checkFixture')(function* (fixturePath: string) {
  const root = yield* fixtureRepository(fixturePath);

  return yield* checkProject(root, fixtureRelease, target);
});

const reported = (fixturePath: string) => Effect.map(checkFixture(fixturePath), pathsAndRules);

it.effect.each(checkedRules)('%s is reported at its path for its fail fixture', (rule) =>
  Effect.gen(function* () {
    const problems = yield* reported(fixture(rule, 'fail'));

    expect(problems).toContainEqual([failPaths[rule], rule]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(checkedRules)(
  '%s is not reported for its pass fixture, which it applies to',
  (rule) =>
    Effect.gen(function* () {
      const root = fixture(rule, 'pass');
      const problems = yield* reported(root);
      const reportedRules = problems.map(([, reportedRule]) => reportedRule);
      const { applies } = rules[rule];
      const neededFile = neededFiles[applies];
      const rulingOut: readonly Rule[] = rulesThatRuleOut[applies];

      const neededKind =
        neededFile === undefined ? 'file' : yield* pathKind(join(root, neededFile));

      expect(reportedRules).not.toContain(rule);
      expect(reportedRules.filter((reportedRule) => rulingOut.includes(reportedRule))).toEqual([]);

      expect(neededKind).toBe('file');
    }).pipe(Effect.provide(NodeServices.layer)),
);

const rulesWithNeededText = checkedRules.filter((rule) => neededTexts[rule] !== undefined);

it.effect.each(rulesWithNeededText)(
  '%s pass fixture holds the text that makes the rule apply',
  (rule) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const [file, text] = neededTexts[rule] ?? ['', ''];

      const fixtureText = yield* fileSystem.readFileString(join(fixture(rule, 'pass'), file));

      expect(fixtureText).toContain(text);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('workflow-pin is reported for each kind of unpinned call in its fail fixture', () =>
  Effect.gen(function* () {
    const problems = yield* checkFixture(fixture('workflow-pin', 'fail'));
    const pinProblems = problems.filter(({ rule }) => rule === 'workflow-pin');

    expect(pinProblems.map(({ path, line }) => [path, line])).toEqual(
      [4, 7, 10, 13, 16, 19].map((line) => ['.github/workflows/calls.yml', line]),
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);
