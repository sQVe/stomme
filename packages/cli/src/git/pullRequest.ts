import { Effect, FileSystem, Result, Schema } from 'effect';

import { readJson } from '../readJson.ts';

export interface PullRequest {
  readonly labels: ReadonlySet<string>;
}

const pullRequestEventSchema = Schema.Struct({
  pull_request: Schema.Struct({
    labels: Schema.Array(Schema.Struct({ name: Schema.String })),
  }),
});

const decodePullRequestEvent = Schema.decodeUnknownResult(pullRequestEventSchema);

// Reads the GitHub event payload. Anything but a pull request event is no pull request.
export const parsePullRequest = (eventText: string): PullRequest | undefined => {
  const decoded = Result.flatMap(readJson(eventText), decodePullRequestEvent);

  return Result.match(decoded, {
    onFailure: () => undefined,
    onSuccess: (event) => ({
      labels: new Set(event.pull_request.labels.map(({ name }) => name)),
    }),
  });
};

// A pull request whose event file cannot be read. No label approves its changes.
export const unlabeledPullRequest: PullRequest = { labels: new Set() };

const pullRequestEvents: ReadonlySet<string> = new Set(['pull_request', 'pull_request_target']);

// GitHub names the event in `GITHUB_EVENT_NAME`, so it marks a pull request run even when the event
// file is unreadable. `GITHUB_BASE_REF` does not, because a local run may set it to pick a target.
export const isPullRequestRun = (eventName: string | undefined): boolean =>
  eventName !== undefined && pullRequestEvents.has(eventName);

// GitHub sets `GITHUB_EVENT_PATH` in every workflow run. Without a readable pull request event, the
// check runs outside a pull request, as in a local run.
export const readPullRequest = (
  eventPath: string | undefined,
): Effect.Effect<PullRequest | undefined, never, FileSystem.FileSystem> => {
  if (eventPath === undefined) {
    return Effect.undefined;
  }

  return Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
    fileSystem.readFileString(eventPath),
  ).pipe(
    Effect.map((text) => parsePullRequest(text)),
    Effect.orElseSucceed(() => undefined),
  );
};

export const hasLabel = (pullRequest: PullRequest | undefined, label: string): boolean =>
  pullRequest?.labels.has(label) ?? false;
