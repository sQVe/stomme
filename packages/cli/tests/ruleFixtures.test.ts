import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { hasAdrIndex } from '../src/adr/adr.ts';
import { checkProject } from '../src/checkProject.ts';
import { ruleFixtures, ruleIds, rules } from '../src/rule.ts';
import type { CheckedRule, Rule } from '../src/rule.ts';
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
  '`docs/adr/README.md` exists': [],
} satisfies Record<Applies, readonly Rule[]>;

const fixture = (rule: Rule, kind: 'fail' | 'pass') =>
  join(repositoryRoot, ruleFixtures(rule), kind);

const reported = (root: string) => Effect.map(checkProject(root), pathsAndRules);

it.effect.each(checkedRules)('%s is reported at its path for its fail fixture', (rule) =>
  Effect.gen(function* () {
    const root = fixture(rule, 'fail');
    const problems = yield* reported(root);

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
      const needsAdrIndex = applies === '`docs/adr/README.md` exists';
      const rulingOut: readonly Rule[] = rulesThatRuleOut[applies];

      expect(reportedRules).not.toContain(rule);
      expect(reportedRules.filter((reportedRule) => rulingOut.includes(reportedRule))).toEqual([]);
      const appliesToFixture = !needsAdrIndex || (yield* hasAdrIndex(root, 'docs/adr'));

      expect(appliesToFixture).toBe(true);
    }).pipe(Effect.provide(NodeServices.layer)),
);
