import type { Rule } from './rule.ts';

export interface Problem {
  readonly rule: Rule;
  readonly path: string;
  readonly message: string;
}
