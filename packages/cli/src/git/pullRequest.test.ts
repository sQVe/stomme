import { describe, expect, it } from 'vitest';

import { deletedTestsLabel } from '../weakenedTest/problems.ts';
import { hasLabel, isPullRequestRun, parsePullRequest } from './pullRequest.ts';

const event = (labels: unknown) => JSON.stringify({ pull_request: { labels } });

const approvesDeletedTests = (text: string) => hasLabel(parsePullRequest(text), deletedTestsLabel);

describe('parsePullRequest', () => {
  it('reads the labels of a pull request event', () => {
    const pullRequest = parsePullRequest(event([{ name: 'bug' }, { name: 'stomme:law-change' }]));

    expect([...(pullRequest?.labels ?? [])]).toEqual(['bug', 'stomme:law-change']);
  });

  it('reads a pull request event with no labels', () => {
    expect(parsePullRequest(event([]))?.labels.size).toBe(0);
  });

  it.each([
    ['an event that is not a pull request', JSON.stringify({ ref: 'refs/heads/main' })],
    ['labels of the wrong shape', event(['stomme:deleted-tests'])],
    ['text that is not JSON', '{'],
  ])('reads no pull request from %s', (_name, text) => {
    expect(parsePullRequest(text)).toBeUndefined();
  });
});

describe('hasLabel', () => {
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

describe('isPullRequestRun', () => {
  it.each(['pull_request', 'pull_request_target'])(
    'marks a %s event as a pull request run',
    (name) => {
      expect(isPullRequestRun(name)).toBe(true);
    },
  );

  it.each([
    ['a local run', undefined],
    ['a push', 'push'],
    ['a merge queue run', 'merge_group'],
  ])('does not mark %s as a pull request run', (_name, eventName) => {
    expect(isPullRequestRun(eventName)).toBe(false);
  });
});
