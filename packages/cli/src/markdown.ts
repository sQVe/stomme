import type { Heading, Link, Nodes, Root, RootContent, TableCell } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Extension } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

export interface MarkdownDocument {
  readonly source: string;
  readonly tree: Root;
}

const sectionDepth = 2;

const parse = (source: string, extension: Extension): MarkdownDocument => ({
  source,
  tree: fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown(), extension],
  }),
});

// Sync and check read the same foundation guides many times, so a source is parsed once. Callers
// share the cached tree and must not change it. A parse with an extension runs its callbacks, so
// it is never cached.
const parsed = new Map<string, MarkdownDocument>();

export const parseMarkdown = (source: string, extension?: Extension): MarkdownDocument => {
  if (extension !== undefined) {
    return parse(source, extension);
  }

  const known = parsed.get(source) ?? parse(source, {});

  parsed.set(source, known);

  return known;
};

// The text as written, markup included, so a caller can compare two nodes or print one as valid
// Markdown. A line break and the indentation around it read as one space.
const sourceBetween = (
  document: MarkdownDocument,
  start: number | undefined,
  end: number | undefined,
): string => {
  if (start === undefined || end === undefined) {
    return '';
  }

  return document.source
    .slice(start, end)
    .replaceAll(/[ \t]*(?:\r\n|\r|\n)[ \t]*/gu, ' ')
    .trim();
};

export const nodeSource = (document: MarkdownDocument, node: Nodes): string =>
  sourceBetween(document, node.position?.start.offset, node.position?.end.offset);

export const innerSource = (
  document: MarkdownDocument,
  parent: Heading | Link | TableCell,
): string =>
  sourceBetween(
    document,
    parent.children.at(0)?.position?.start.offset,
    parent.children.at(-1)?.position?.end.offset,
  );

// The text a reader sees, without markup, so `## **Index**` and `## <em>Index</em>` read as
// `Index`.
export const plainText = (node: Nodes): string => {
  if (node.type === 'html') {
    return '';
  }

  if ('value' in node) {
    return node.value;
  }

  if ('children' in node) {
    return node.children.map((child) => plainText(child)).join('');
  }

  return '';
};

export const sectionContent = (document: MarkdownDocument, title: string): RootContent[] => {
  const nodes = document.tree.children;

  const start = nodes.findIndex(
    (node) =>
      node.type === 'heading' && node.depth === sectionDepth && plainText(node).trim() === title,
  );

  if (start === -1) {
    return [];
  }

  const body = nodes.slice(start + 1);
  const end = body.findIndex((node) => node.type === 'heading' && node.depth <= sectionDepth);

  return end === -1 ? body : body.slice(0, end);
};
