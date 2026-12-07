import { join } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { entryKind } from '../pathKind.ts';
import { agentsFile } from './agentsBlock.ts';
import { linkTargets, relativeLink, resolveLink } from './syncedLinks.ts';
import type { SyncedFile } from './syncedLinks.ts';
import { syncedPath } from './syncRecord.ts';
import { refuse } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';

export const checkBlockLinks = Effect.fn('checkBlockLinks')(function* (
  root: string,
  block: string,
  files: readonly SyncedFile[],
): Effect.fn.Return<void, PlatformError.PlatformError | SyncRefusal, FileSystem.FileSystem> {
  const synced = new Set(files.map(({ key }) => syncedPath(key)));

  for (const target of linkTargets(block)) {
    const link = relativeLink(target);
    const resolved = link === undefined ? undefined : resolveLink('', link.path);
    const isSynced = resolved !== undefined && synced.has(resolved);

    if (link === undefined || isSynced) {
      continue;
    }

    const exists = resolved !== undefined && (yield* entryKind(join(root, resolved))) === 'file';

    if (!exists) {
      return yield* refuse({ reason: 'block-link', path: agentsFile, target });
    }
  }

  return yield* Effect.void;
});
