import { describe, expect, it } from 'vitest';

import type { Violation } from './config/text.ts';
import type { Problem } from './problem.ts';
import { applyViolations, growthProblems } from './violation.ts';

const moduleRowProblem = (key: string): Problem => ({
  rule: 'module-row-path',
  path: 'stomme.toml',
  message: 'names a missing path',
  key,
});

describe('applyViolations', () => {
  it('drops each problem an entry records and keeps the rest', () => {
    const problems = [moduleRowProblem('a:src/a.ts'), moduleRowProblem('b:src/b.ts')];

    const violations: Violation[] = [
      { path: 'stomme.toml', rule: 'module-row-path', key: 'a:src/a.ts' },
    ];

    expect(applyViolations(problems, violations)).toEqual([moduleRowProblem('b:src/b.ts')]);
  });

  it('reports an entry that matches no problem as stale at stomme.toml', () => {
    const violations: Violation[] = [
      { path: 'src/a.ts', rule: 'folder-noun-repeat', key: 'aB.ts' },
    ];

    expect(applyViolations([], violations)).toEqual([
      {
        rule: 'violation-stale',
        path: 'stomme.toml',
        message:
          'records rule `folder-noun-repeat` at `src/a.ts` with key `aB.ts`, but no problem matches; remove the entry',
      },
    ]);
  });

  it.each(['react-component-file', 'module-imports'] as const)(
    'does not report an entry for `%s`, which this check does not run',
    (rule) => {
      const violations = [{ path: 'src/a.tsx', rule, key: 'a' }];

      expect(applyViolations([], violations)).toEqual([]);
    },
  );

  it.each<{ name: string; violation: Violation }>([
    { name: 'path', violation: { path: 'other.toml', rule: 'module-row-path', key: 'a:src/a.ts' } },
    { name: 'rule', violation: { path: 'stomme.toml', rule: 'role-path', key: 'a:src/a.ts' } },
    { name: 'key', violation: { path: 'stomme.toml', rule: 'module-row-path', key: 'b' } },
  ])('keeps the problem and reports the entry when only the $name differs', ({ violation }) => {
    const problems = applyViolations([moduleRowProblem('a:src/a.ts')], [violation]);

    expect(problems.map(({ rule }) => rule)).toEqual(['module-row-path', 'violation-stale']);
  });
});

const targetText = (key: string) => `schema = 1

[[violations]]
path = "stomme.toml"
rule = "module-row-path"
key = "${key}"
`;

const messages = (problems: readonly Problem[]) =>
  problems.map(({ rule, path, message }) => [rule, path, message]);

describe('growthProblems', () => {
  const entry: Violation = { path: 'stomme.toml', rule: 'module-row-path', key: 'a:src/a.ts' };
  const reference = 'refs/remotes/origin/main';

  it('reports an entry the target branch does not record', () => {
    const problems = growthProblems([entry], { kind: 'text', text: targetText('b') }, reference);

    expect(messages(problems)).toEqual([
      [
        'violation-growth',
        'stomme.toml',
        'records rule `module-row-path` at `stomme.toml` with key `a:src/a.ts`, which `refs/remotes/origin/main` does not record; fix the break instead of recording it',
      ],
    ]);
  });

  it.each([
    { name: 'path', target: { path: 'other.toml', rule: 'module-row-path' } },
    { name: 'rule', target: { path: 'stomme.toml', rule: 'role-path' } },
  ])('reports an entry whose $name differs from the target entry', ({ target }) => {
    const text = `[[violations]]\npath = "${target.path}"\nrule = "${target.rule}"\nkey = "a:src/a.ts"\n`;
    const problems = growthProblems([entry], { kind: 'text', text }, reference);

    expect(problems.map(({ rule }) => rule)).toEqual(['violation-growth']);
  });

  it('accepts entries the target branch records', () => {
    const problems = growthProblems(
      [entry],
      { kind: 'text', text: targetText('a:src/a.ts') },
      reference,
    );

    expect(problems).toEqual([]);
  });

  it('accepts any entries when the target branch has no stomme.toml', () => {
    expect(growthProblems([entry], { kind: 'missing' }, reference)).toEqual([]);
  });

  it('accepts no entries without reading the target', () => {
    const unavailable = { kind: 'unavailable', reason: 'the ref does not resolve' } as const;

    expect(growthProblems([], unavailable, reference)).toEqual([]);
  });

  it('reports an unreadable target once and asks to fetch it', () => {
    const unavailable = { kind: 'unavailable', reason: 'the ref `x` does not resolve' } as const;

    expect(messages(growthProblems([entry, entry], unavailable, reference))).toEqual([
      [
        'violation-growth',
        'stomme.toml',
        'cannot read `stomme.toml` from `refs/remotes/origin/main`: the ref `x` does not resolve; fetch `refs/remotes/origin/main` and try again',
      ],
    ]);
  });

  it.each([
    { name: 'invalid TOML', text: 'violations = [' },
    { name: 'a list that is not an array', text: 'violations = 1' },
    { name: 'an entry without a key', text: '[[violations]]\npath = "a"\nrule = "b"\n' },
    { name: 'an entry with a number', text: '[[violations]]\npath = "a"\nrule = "b"\nkey = 1\n' },
  ])('reports a target list it cannot read: $name', ({ text }) => {
    expect(messages(growthProblems([entry], { kind: 'text', text }, reference))).toEqual([
      [
        'violation-growth',
        'stomme.toml',
        'cannot read the `violations` list from `stomme.toml` on `refs/remotes/origin/main`',
      ],
    ]);
  });
});
