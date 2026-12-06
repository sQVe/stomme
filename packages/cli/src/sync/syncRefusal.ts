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
