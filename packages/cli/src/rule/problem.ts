import type { PullRequest } from '../git/pullRequest.ts';
import type { Rule } from './rule.ts';

export interface Problem {
  readonly rule: Rule;
  readonly path: string;
  readonly pullRequestOnly?: true;
  readonly message: string;
  readonly line?: number | undefined;
  // Tells apart two problems of one rule at one path, so a recorded violation names one of them.
  readonly key?: string;
}

export const splitNotices = (
  problems: readonly Problem[],
  pullRequest: PullRequest | undefined,
): { readonly failing: Problem[]; readonly notices: Problem[] } => {
  if (pullRequest !== undefined) {
    return { failing: [...problems], notices: [] };
  }

  return {
    failing: problems.filter((problem) => !problem.pullRequestOnly),
    notices: problems.filter((problem) => problem.pullRequestOnly),
  };
};
