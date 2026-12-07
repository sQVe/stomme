import { Result, Schema } from 'effect';
import { parse as parseToml } from 'smol-toml';

import type { ConfigFile } from './config/schema.ts';
import type { Problem } from './problem.ts';
import { isRule, rules } from './rule.ts';
import type { TargetFile } from './targetBranch.ts';

export type Violation = NonNullable<ConfigFile['violations']>[number];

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
const isChecked = (rule: string): boolean =>
  isRule(rule) && rules[rule].enforcement.kind === 'enforced';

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
  violations: Schema.optionalKey(
    Schema.Array(Schema.Struct({ path: Schema.String, rule: Schema.String, key: Schema.String })),
  ),
});

const decodeTargetList = Schema.decodeUnknownResult(targetListSchema);

const parseTargetToml = (text: string): Result.Result<unknown, undefined> => {
  try {
    return Result.succeed(parseToml(text));
  } catch {
    return Result.fail(undefined);
  }
};

const entryIdentity = ({ path, rule, key }: Violation): string => JSON.stringify([path, rule, key]);

const targetEntries = (text: string): Set<string> | undefined => {
  const decoded = Result.flatMap(parseTargetToml(text), (table) => decodeTargetList(table));

  if (Result.isFailure(decoded)) {
    return undefined;
  }

  return new Set((decoded.success.violations ?? []).map(entryIdentity));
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
    .filter((violation) => !existing.has(entryIdentity(violation)))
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
