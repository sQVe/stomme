import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { repositoryRoot } from '../../src/repositoryRoot.ts';

const postingHelperFixture = join(
  repositoryRoot,
  'packages/tasks/tests/fixtures/ocrPostReviewCommentsExports.cjs.txt',
);

export const postingHelperPath = '.ocr-action/scripts/github-actions/post-review-comments.js';
export const summaryMarker = '<!-- ocr-summary -->';
export const head = '8c6c9a2f49891c7f86c7a82f380f5c32519c52a6';
export const otherHead = '0b836765f754d4d652906821e5d850a9c90d778f';
export const mergeBase = 'aabbccddeeff00112233445566778899aabbccdd';

export const readPinnedHelper = Effect.fn('readPinnedHelper')(function* (): Effect.fn.Return<
  string,
  PlatformError.PlatformError,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;

  return yield* fileSystem.readFileString(postingHelperFixture);
});
