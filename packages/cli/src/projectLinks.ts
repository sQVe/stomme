import { join, posix } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { syncedFolder } from './config/text.ts';
import { pathKind, resolvesInside } from './pathKind.ts';
import { isInsideFolder } from './projectPath.ts';
import type { Problem } from './rule/problem.ts';
import {
  decodeAnchor,
  headingAnchors,
  isMarkdown,
  markdownLinks,
  relativeLink,
  resolveLink,
} from './sync/syncedLinks.ts';

// Sync checks the links inside the synced folder itself.
const isProjectMarkdown = (path: string): boolean =>
  isMarkdown(path) && !isInsideFolder(path, syncedFolder);

// What is wrong with a link from the file at `path`, or undefined when it resolves or does not
// point into the synced folder.
const linkFault = Effect.fn('linkFault')(function* (
  root: string,
  path: string,
  target: string,
  anchorsByPath: Map<string, Set<string>>,
): Effect.fn.Return<string | undefined, PlatformError.PlatformError, FileSystem.FileSystem> {
  const link = relativeLink(target);

  if (link === undefined) {
    return undefined;
  }

  const resolved = resolveLink(posix.dirname(path), link.path);

  if (resolved === undefined || !isInsideFolder(resolved, syncedFolder)) {
    return undefined;
  }

  const kind = yield* pathKind(join(root, resolved));

  if (kind === 'missing') {
    return `links to \`${target}\`, which does not exist`;
  }

  if (kind !== 'file') {
    return `links to \`${target}\`, which is not a file`;
  }

  if (!(yield* resolvesInside(join(root, resolved), root))) {
    return `links to \`${target}\`, which resolves outside the project`;
  }

  if (link.anchor === undefined || !isMarkdown(resolved)) {
    return undefined;
  }

  const anchor = decodeAnchor(link.anchor);
  const fault = `links to \`${link.path}\`, which has no heading for \`#${link.anchor}\``;

  if (anchor === undefined) {
    return fault;
  }

  let anchors = anchorsByPath.get(resolved);

  if (anchors === undefined) {
    const fileSystem = yield* FileSystem.FileSystem;
    const text = yield* fileSystem.readFileString(join(root, resolved));

    anchors = headingAnchors(text);
    anchorsByPath.set(resolved, anchors);
  }

  if (anchors.has(anchor)) {
    return undefined;
  }

  return fault;
});

export const checkProjectLinks = Effect.fn('checkProjectLinks')(function* (
  root: string,
  files: readonly string[],
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const problems: Problem[] = [];
  const anchorsByPath = new Map<string, Set<string>>();

  for (const path of files.filter((file) => isProjectMarkdown(file))) {
    const text = yield* fileSystem.readFileString(join(root, path));

    for (const { target, line } of markdownLinks(text)) {
      const message = yield* linkFault(root, path, target, anchorsByPath);

      if (message !== undefined) {
        problems.push({ rule: 'synced-link', path, line, key: target, message });
      }
    }
  }

  return problems;
});
