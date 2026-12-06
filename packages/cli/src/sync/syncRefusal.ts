import { Data } from 'effect';

export type RefusalReason =
  | 'block-link'
  | 'block-markers'
  | 'broken-installation'
  | 'broken-link'
  | 'edited'
  | 'extra-file'
  | 'malformed-record'
  | 'no-stomme'
  | 'not-a-directory'
  | 'not-a-file'
  | 'package-manifest'
  | 'symbolic-link';

// Sync and guides refuse before they write, so a refusal leaves every file as it was.
export class SyncRefusal extends Data.TaggedError('SyncRefusal')<{
  readonly reason: RefusalReason;
  readonly path: string;
  readonly detail: string;
}> {}
