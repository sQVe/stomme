import { join } from 'node:path';

import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { checkProject } from '../src/checkProject.ts';
import { pathKind } from '../src/pathKind.ts';
import { ruleFixtures, ruleIds, rules } from '../src/rule.ts';
import type { CheckedRule, Rule } from '../src/rule.ts';
import { fixtureRelease } from './fixtureRelease.ts';
import { pathsAndRules } from './pathsAndRules.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runOnDisk } from './runOnDisk.ts';

type Applies = (typeof rules)[CheckedRule]['applies'];

const isChecked = (rule: Rule): rule is CheckedRule => rules[rule].enforcement.kind === 'enforced';

const checkedRules = ruleIds.filter((rule) => isChecked(rule));

const failPaths = {
  'no-stomme': 'stomme.toml',
  'broken-installation': 'stomme.toml',
  'role-name': 'stomme.toml',
  'role-path': 'stomme.toml',
  'role-folder': 'src/tool',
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
} satisfies Record<CheckedRule, string>;

// A pass fixture proves nothing when the rule does not apply to it, so each condition a checked
// rule applies under names the rules that tell the fixture does not meet it.
const rulesThatRuleOut = {
  always: [],
  '`stomme.toml` exists': ['no-stomme'],
  '`stomme.toml` is valid': ['no-stomme', 'broken-installation'],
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

const fixture = (rule: Rule, kind: 'fail' | 'pass') =>
  join(repositoryRoot, ruleFixtures(rule), kind);

const reported = (root: string) =>
  runOnDisk(Effect.map(checkProject(root, fixtureRelease), pathsAndRules));

it.each(checkedRules)('%s is reported at its path for its fail fixture', async (rule) => {
  expect(await reported(fixture(rule, 'fail'))).toContainEqual([failPaths[rule], rule]);
});

it.each(checkedRules)(
  '%s is not reported for its pass fixture, which it applies to',
  async (rule) => {
    const root = fixture(rule, 'pass');
    const reportedRules = (await reported(root)).map(([, reportedRule]) => reportedRule);
    const { applies } = rules[rule];
    const neededFile = neededFiles[applies];
    const rulingOut: readonly Rule[] = rulesThatRuleOut[applies];

    const neededKind =
      neededFile === undefined ? 'file' : await runOnDisk(pathKind(join(root, neededFile)));

    expect(reportedRules).not.toContain(rule);
    expect(reportedRules.filter((reportedRule) => rulingOut.includes(reportedRule))).toEqual([]);
    expect(neededKind).toBe('file');
  },
);

it('workflow-pin is reported for each kind of unpinned call in its fail fixture', async () => {
  const problems = await runOnDisk(checkProject(fixture('workflow-pin', 'fail'), fixtureRelease));
  const pinProblems = problems.filter(({ rule }) => rule === 'workflow-pin');

  expect(pinProblems.map(({ path, line }) => [path, line])).toEqual(
    [4, 7, 10, 13, 16, 19].map((line) => ['.github/workflows/calls.yml', line]),
  );
});
