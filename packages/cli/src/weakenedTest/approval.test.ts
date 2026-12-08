import { describe, expect, it } from 'vitest';

import { approvesDeletedTests } from './approval.ts';

const event = (labels: unknown) => JSON.stringify({ pull_request: { labels } });

describe('approvesDeletedTests', () => {
  it('approves a pull request event with the label', () => {
    expect(approvesDeletedTests(event([{ name: 'bug' }, { name: 'stomme:deleted-tests' }]))).toBe(
      true,
    );
  });

  it.each([
    ['a pull request without the label', event([{ name: 'bug' }])],
    ['an event that is not a pull request', JSON.stringify({ ref: 'refs/heads/main' })],
    ['labels of the wrong shape', event(['stomme:deleted-tests'])],
    ['text that is not JSON', '{'],
  ])('does not approve %s', (_name, text) => {
    expect(approvesDeletedTests(text)).toBe(false);
  });
});
