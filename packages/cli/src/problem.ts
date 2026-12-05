import type { Rule } from './rule/rule.ts';

export interface Problem {
  readonly rule: Rule;
  readonly path: string;
  readonly message: string;
  readonly line?: number | undefined;
  // Tells apart two problems of one rule at one path, so a recorded violation names one of them.
  readonly key?: string;
}
