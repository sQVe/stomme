import type { Heading, Link, Root, RootContent, TableCell } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

export interface MarkdownDocument {
  readonly source: string;
  readonly tree: Root;
}

const sectionDepth = 2;

export const parseMarkdown = (source: string): MarkdownDocument => ({
  source,
  tree: fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  }),
});

// The text as written, markup included, so a caller can compare two nodes or print one as valid
// Markdown. A line break inside the node reads as one space.
export const innerSource = (
  document: MarkdownDocument,
  parent: Heading | Link | TableCell,
): string => {
  const start = parent.children.at(0)?.position?.start.offset;
  const end = parent.children.at(-1)?.position?.end.offset;

  if (start === undefined || end === undefined) {
    return '';
  }

  return document.source.slice(start, end).replaceAll(/\s+/gu, ' ').trim();
};

export const sectionContent = (document: MarkdownDocument, title: string): RootContent[] => {
  const nodes = document.tree.children;

  const start = nodes.findIndex(
    (node) =>
      node.type === 'heading' &&
      node.depth === sectionDepth &&
      innerSource(document, node) === title,
  );

  if (start === -1) {
    return [];
  }

  const body = nodes.slice(start + 1);
  const end = body.findIndex((node) => node.type === 'heading' && node.depth <= sectionDepth);

  return end === -1 ? body : body.slice(0, end);
};
