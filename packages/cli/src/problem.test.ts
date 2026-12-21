import { describe, expect, it } from 'vitest';

import { splitNotices } from './problem.ts';
import type { Problem } from './problem.ts';

describe('splitNotices', () => {
  const law: Problem = {
    rule: 'law-change',
    pullRequestOnly: true,
    path: 'verification/laws/a.md',
    message: 'changes',
  };

  const other: Problem = { rule: 'required-part', path: 'LICENSE', message: 'missing' };

  it('fails on law changes in a pull request', () => {
    expect(splitNotices([law, other], { labels: new Set() })).toEqual({
      failing: [law, other],
      notices: [],
    });
  });

  it('turns law changes into notices outside a pull request', () => {
    expect(splitNotices([law, other], undefined)).toEqual({
      failing: [other],
      notices: [law],
    });
  });
});
