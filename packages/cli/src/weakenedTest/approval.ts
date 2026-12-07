import { Effect, FileSystem, Result, Schema } from 'effect';

import { readJson } from '../readJson.ts';
import { deletedTestsLabel } from './problems.ts';

const pullRequestEventSchema = Schema.Struct({
  pull_request: Schema.Struct({
    labels: Schema.Array(Schema.Struct({ name: Schema.String })),
  }),
});

const decodePullRequestEvent = Schema.decodeUnknownResult(pullRequestEventSchema);

// Reads the GitHub event payload. Anything but a pull request event that carries the label leaves
// deleted test cases reported.
export const approvesDeletedTests = (eventText: string): boolean => {
  const decoded = Result.flatMap(readJson(eventText), (json) =>
    Result.mapError(decodePullRequestEvent(json), (error) => error.message),
  );

  return Result.match(decoded, {
    onFailure: () => false,
    onSuccess: (event) => event.pull_request.labels.some(({ name }) => name === deletedTestsLabel),
  });
};

// GitHub sets `GITHUB_EVENT_PATH` in every workflow run. Without a readable event file, nothing
// approves deleted test cases.
export const readDeletionApproval = (
  eventPath: string | undefined,
): Effect.Effect<boolean, never, FileSystem.FileSystem> => {
  if (eventPath === undefined) {
    return Effect.succeed(false);
  }

  return Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
    fileSystem.readFileString(eventPath),
  ).pipe(
    Effect.map((text) => approvesDeletedTests(text)),
    Effect.orElseSucceed(() => false),
  );
};
