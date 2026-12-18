import { posix } from 'node:path';

import type { Nodes } from 'mdast';
import type { Extension } from 'mdast-util-from-markdown';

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

interface MarkdownLink {
  readonly target: string;
  // The line of the link, or of the definition a reference link uses.
  readonly line: number | undefined;
}

const collectLinks = (node: Nodes, links: MarkdownLink[]): void => {
  const hasTarget = node.type === 'link' || node.type === 'image' || node.type === 'definition';

  if (hasTarget) {
    links.push({ target: node.url, line: node.position?.start.line });
  }

  if ('children' in node) {
    for (const child of node.children) {
      collectLinks(child, links);
    }
  }
};

export const markdownLinks = (text: string): MarkdownLink[] => {
  const links: MarkdownLink[] = [];

  collectLinks(parseMarkdown(text).tree, links);

  return links;
};

export const linkTargets = (text: string): string[] =>
  markdownLinks(text).map(({ target }) => target);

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

export const headingAnchors = (text: string): Set<string> => {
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

const leadingDirectorySteps = /^(?:\.{1,2}\/)+/u;
const byteOrderMark = '\uFEFF';

// encodeURIComponent leaves parentheses, which would close a Markdown destination. It throws on a
// lone surrogate, which the file system already reads as U+FFFD.
const urlSegment = (segment: string) =>
  segment === '..'
    ? segment
    : encodeURIComponent(segment.toWellFormed()).replaceAll('(', '%28').replaceAll(')', '%29');

// Move the URL's base while keeping the spelling of the rest of the destination.
const rebaseTarget = (target: string, from: string, to: string) => {
  const steps = leadingDirectorySteps.exec(target)?.[0] ?? '';
  const base = posix.join(from, steps);
  const folder = posix.relative(to, base) || '.';
  const urlFolder = folder.split('/').map(urlSegment).join('/');

  return `${urlFolder}/${target.slice(steps.length)}`;
};

const rebaseLinksInText = (source: string, from: string, to: string): string => {
  const chunks: string[] = [];
  let copied = 0;

  const extension: Extension = {
    afterExit(token) {
      const isDestination =
        token.type === 'resourceDestinationString' || token.type === 'definitionDestinationString';

      if (!isDestination) {
        return;
      }

      const node = this.stack.at(-1);

      if (node === undefined || !('url' in node) || relativeLink(node.url) === undefined) {
        return;
      }

      const start = token.start.offset;
      const end = token.end.offset;
      const target = source.slice(start, end);

      chunks.push(source.slice(copied, start), rebaseTarget(target, from, to));
      copied = end;
    },
  };

  parseMarkdown(source, extension);
  chunks.push(source.slice(copied));

  return chunks.join('');
};

const leadingByteOrderMarks = new RegExp(`^${byteOrderMark}+`, 'u');

// The Markdown parser skips a byte order mark, so its token offsets start after it.
export const rebaseMarkdownLinks = (source: string, from: string, to: string): string => {
  const marks = leadingByteOrderMarks.exec(source)?.[0] ?? '';

  return marks + rebaseLinksInText(source.slice(marks.length), from, to);
};

const namesFolder = /(?:^|\/)\.?$/u;

// Returns undefined for a path that climbs above the folder it starts from, or that holds a
// backslash, which Windows reads as a separator although a URL does not.
export const resolveLink = (base: string, path: string): string | undefined => {
  if (path.includes('\\')) {
    return undefined;
  }

  const joined = posix.normalize(posix.join(base, path));
  const resolved = namesFolder.test(path) && !joined.endsWith('/') ? `${joined}/` : joined;

  return resolved === '..' || resolved.startsWith('../') ? undefined : resolved;
};

// An anchor that does not percent-decode names no heading.
export const decodeAnchor = (anchor: string): string | undefined => {
  try {
    return decodeURIComponent(anchor);
  } catch (error) {
    if (!(error instanceof URIError)) {
      throw error;
    }

    return undefined;
  }
};

export const isMarkdown = (key: string): boolean => key.endsWith('.md');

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

      if (link.anchor === undefined || !isMarkdown(resolved)) {
        continue;
      }

      const anchor = decodeAnchor(link.anchor);

      if (anchor === undefined || !anchorsOf(resolved, content).has(anchor)) {
        return { path: file.key, target };
      }
    }
  }

  return undefined;
};
