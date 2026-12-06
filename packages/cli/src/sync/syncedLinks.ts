import { posix } from 'node:path';

import type { Nodes } from 'mdast';

import { parseMarkdown, plainText } from '../markdown.ts';

export interface SyncedFile {
  // The path below the synced folder, which is also the file's key in the record.
  readonly key: string;
  readonly content: string;
}

export interface BrokenLink {
  readonly path: string;
  readonly target: string;
}

interface RelativeLink {
  readonly path: string;
  readonly anchor: string | undefined;
}

const collectTargets = (node: Nodes, targets: string[]): void => {
  const hasTarget = node.type === 'link' || node.type === 'image' || node.type === 'definition';

  if (hasTarget) {
    targets.push(node.url);
  }

  if ('children' in node) {
    for (const child of node.children) {
      collectTargets(child, targets);
    }
  }
};

export const linkTargets = (text: string): string[] => {
  const targets: string[] = [];

  collectTargets(parseMarkdown(text).tree, targets);

  return targets;
};

const collectHeadings = (node: Nodes, headings: string[]): void => {
  if (node.type === 'heading') {
    headings.push(plainText(node));
  }

  if ('children' in node) {
    for (const child of node.children) {
      collectHeadings(child, headings);
    }
  }
};

// GitHub keeps letters, marks, digits and connector punctuation, and turns spaces into hyphens.
const slug = (heading: string): string =>
  heading
    .toLowerCase()
    .replaceAll(/[^\p{Letter}\p{Mark}\p{Decimal_Number}\p{Connector_Punctuation} -]/gu, '')
    .replaceAll(' ', '-');

const headingAnchors = (text: string): Set<string> => {
  const headings: string[] = [];
  const anchors = new Set<string>();

  collectHeadings(parseMarkdown(text).tree, headings);

  for (const heading of headings) {
    const base = slug(heading);
    let anchor = base;
    let suffix = 0;

    while (anchors.has(anchor)) {
      suffix += 1;
      anchor = `${base}-${suffix}`;
    }

    anchors.add(anchor);
  }

  return anchors;
};

const schemePattern = /^[a-z][\d+.a-z-]*:/iu;

// A link with a scheme, a root path or only an anchor does not point into the synced set.
export const relativeLink = (target: string): RelativeLink | undefined => {
  const pointsElsewhere =
    target.startsWith('#') || target.startsWith('/') || schemePattern.test(target);

  if (target === '' || pointsElsewhere) {
    return undefined;
  }

  const [path = '', ...anchorParts] = target.split('#');
  const anchor = anchorParts.join('#');

  return { path, anchor: anchor === '' ? undefined : anchor };
};

// Returns undefined for a path that climbs above the folder it starts from.
export const resolveLink = (base: string, path: string): string | undefined => {
  const resolved = posix.normalize(posix.join(base, path));

  return resolved === '..' || resolved.startsWith('../') ? undefined : resolved;
};

const decodeAnchor = (anchor: string): string | undefined => {
  try {
    return decodeURIComponent(anchor);
  } catch (error) {
    if (!(error instanceof URIError)) {
      throw error;
    }

    return undefined;
  }
};

const isMarkdown = (key: string) => key.endsWith('.md');

export const brokenLink = (files: readonly SyncedFile[]): BrokenLink | undefined => {
  const contents = new Map(files.map((file) => [file.key, file.content]));
  const anchors = new Map<string, Set<string>>();

  const anchorsOf = (key: string, content: string) => {
    const known = anchors.get(key) ?? headingAnchors(content);

    anchors.set(key, known);

    return known;
  };

  for (const file of files.filter((candidate) => isMarkdown(candidate.key))) {
    const base = posix.dirname(file.key);

    for (const target of linkTargets(file.content)) {
      const link = relativeLink(target);

      if (link === undefined) {
        continue;
      }

      const resolved = resolveLink(base, link.path);
      const content = resolved === undefined ? undefined : contents.get(resolved);

      if (resolved === undefined || content === undefined) {
        return { path: file.key, target };
      }

      const anchor = link.anchor === undefined ? undefined : decodeAnchor(link.anchor);
      const checksAnchor = link.anchor !== undefined && isMarkdown(resolved);

      const anchorMissing = anchor === undefined || !anchorsOf(resolved, content).has(anchor);

      if (checksAnchor && anchorMissing) {
        return { path: file.key, target };
      }
    }
  }

  return undefined;
};
