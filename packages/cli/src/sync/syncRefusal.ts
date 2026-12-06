import { Data, Effect } from 'effect';

import type { Problem } from '../problem.ts';
import type { BlockSearch } from './agentsBlock.ts';

type BrokenBlock = Extract<BlockSearch, { readonly kind: 'broken' }>;

export type Refusal =
  | {
      readonly reason: 'broken-installation' | 'no-stomme';
      readonly path: string;
      readonly problems: readonly Problem[];
    }
  | {
      readonly reason: 'block-link' | 'broken-link';
      readonly path: string;
      readonly target: string;
    }
  | {
      readonly reason: 'block-markers';
      readonly path: string;
      readonly problem: BrokenBlock['problem'];
      readonly marker: BrokenBlock['marker'];
    }
  | {
      readonly reason: 'malformed-record' | 'ocr-rules' | 'package-manifest';
      readonly path: string;
      readonly problem: string;
    }
  | {
      readonly reason:
        | 'edited'
        | 'extra-file'
        | 'not-a-directory'
        | 'not-a-file'
        | 'not-a-folder'
        | 'not-text'
        | 'symbolic-link';
      readonly path: string;
    };

export type RefusalReason = Refusal['reason'];

// Sync and guides refuse before they write, so a refusal leaves every file as it was.
export class SyncRefusal extends Data.TaggedError('SyncRefusal')<{ readonly refusal: Refusal }> {}

export const refuse = (refusal: Refusal): Effect.Effect<never, SyncRefusal> =>
  Effect.fail(new SyncRefusal({ refusal }));

const fixedRefusalMessages = {
  edited: 'differs from the synced text; undo the edit or remove the file',
  'extra-file': 'is not owned by stomme; remove it',
  'not-a-directory': 'is not a directory',
  'not-a-file': 'is not a regular file',
  'not-a-folder': 'is not a folder',
  'not-text': 'is not valid UTF-8 text',
  'symbolic-link': 'is a symbolic link; use a regular file or folder',
};

// What is wrong with the path of a refusal that names no installation problems.
export const refusalMessage = (
  refusal: Exclude<Refusal, { readonly problems: unknown }>,
): string => {
  if (refusal.reason === 'block-link') {
    return `the managed block links to \`${refusal.target}\`, which does not exist`;
  }

  if (refusal.reason === 'block-markers') {
    return `has a ${refusal.problem} ${refusal.marker} marker; keep one start and one end marker`;
  }

  if (refusal.reason === 'broken-link') {
    return `links to \`${refusal.target}\`, which is not in the synced set`;
  }

  if (refusal.reason === 'malformed-record') {
    return `is not a valid sync record: ${refusal.problem}`;
  }

  if (refusal.reason === 'package-manifest' || refusal.reason === 'ocr-rules') {
    return refusal.problem;
  }

  return fixedRefusalMessages[refusal.reason];
};
