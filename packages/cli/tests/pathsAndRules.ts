import type { Problem } from '../src/rule/problem.ts';
import type { Rule } from '../src/rule/rule.ts';

export const pathsAndRules = (problems: readonly Problem[]): [string, Rule][] =>
  problems.map(({ path, rule }) => [path, rule]);
