import { Result, Schema } from 'effect';

import { violationSchema } from './config/schema.ts';
import { readToml, violationIdentity } from './config/text.ts';
import type { Violation } from './config/text.ts';
import type { Problem } from './problem.ts';
import { rules } from './rule.ts';
import type { Rule } from './rule.ts';
import type { TargetFile } from './targetBranch.ts';

const records = (violation: Violation, problem: Problem): boolean =>
  violation.path === problem.path &&
  violation.rule === problem.rule &&
  violation.key === problem.key;

const staleProblem = ({ path, rule, key }: Violation): Problem => ({
  rule: 'violation-stale',
  path: 'stomme.toml',
  message: `records rule \`${rule}\` at \`${path}\` with key \`${key}\`, but no problem matches; remove the entry`,
});

// An entry for a rule this package does not check, such as one a lint plugin owns or one not yet
// ported, can match no problem here, so it is never stale.
const isChecked = (rule: Rule): boolean => rules[rule].enforcement.kind === 'enforced';

// Drops the problems that `[[violations]]` records, and reports each entry that records none.
export const applyViolations = (
  problems: readonly Problem[],
  violations: readonly Violation[],
): Problem[] => {
  const isRecorded = (problem: Problem) =>
    violations.some((violation) => records(violation, problem));

  const isStale = (violation: Violation) =>
    isChecked(violation.rule) && !problems.some((problem) => records(violation, problem));

  return [
    ...problems.filter((problem) => !isRecorded(problem)),
    ...violations.filter((violation) => isStale(violation)).map(staleProblem),
  ];
};

const growthProblem = (message: string): Problem => ({
  rule: 'violation-growth',
  path: 'stomme.toml',
  message,
});

// Only the target's entries matter, so every other field is ignored and left unchecked.
const targetListSchema = Schema.Struct({
  violations: Schema.optionalKey(Schema.Array(violationSchema)),
});

const decodeTargetList = Schema.decodeUnknownResult(targetListSchema);

const targetEntries = (text: string): Set<string> | undefined => {
  const toml = readToml(text);

  if (toml.kind === 'broken') {
    return undefined;
  }

  const decoded = decodeTargetList(toml.table);

  if (Result.isFailure(decoded)) {
    return undefined;
  }

  return new Set((decoded.success.violations ?? []).map(violationIdentity));
};

const growthAgainst = (
  violations: readonly Violation[],
  text: string,
  reference: string,
): Problem[] => {
  const existing = targetEntries(text);

  if (existing === undefined) {
    return [
      growthProblem(`cannot read the \`violations\` list from \`stomme.toml\` on \`${reference}\``),
    ];
  }

  return violations
    .filter((violation) => !existing.has(violationIdentity(violation)))
    .map(({ path, rule, key }) =>
      growthProblem(
        `records rule \`${rule}\` at \`${path}\` with key \`${key}\`, which \`${reference}\` does not record; fix the break instead of recording it`,
      ),
    );
};

// Fails each entry that the target branch does not record, so a change cannot hide a new break by
// recording it. A target without `stomme.toml` is a project that adopts the rules.
export const growthProblems = (
  violations: readonly Violation[],
  target: TargetFile,
  reference: string,
): Problem[] => {
  if (violations.length === 0 || target.kind === 'missing') {
    return [];
  }

  if (target.kind === 'unavailable') {
    return [
      growthProblem(
        `cannot read \`stomme.toml\` from \`${reference}\`: ${target.reason}; fetch \`${reference}\` and try again`,
      ),
    ];
  }

  return growthAgainst(violations, target.text, reference);
};
