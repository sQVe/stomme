import type { ListItem, Nodes } from 'mdast';

import { innerSource, parseMarkdown, sectionContent } from '../markdown.ts';
import type { MarkdownDocument } from '../markdown.ts';
import { adrNumber } from './adrFile.ts';

export interface IndexEntry {
  readonly file: string;
  readonly label: string;
}

export interface AdrIndex {
  readonly entries: readonly IndexEntry[];
  readonly strayLinks: readonly string[];
  readonly retiredNumbers: ReadonlySet<string>;
}

const currentFolder = './';
const fragmentOrQuery = /[#?]/u;

const entryOf = (document: MarkdownDocument, item: ListItem): IndexEntry | undefined => {
  const [paragraph] = item.children;

  if (paragraph?.type !== 'paragraph' || paragraph.children.length !== 1) {
    return undefined;
  }

  const [link] = paragraph.children;

  if (link?.type !== 'link') {
    return undefined;
  }

  const file = link.url.startsWith(currentFolder) ? link.url.slice(currentFolder.length) : link.url;

  if (fragmentOrQuery.test(file)) {
    return undefined;
  }

  if (adrNumber(file) === undefined) {
    return undefined;
  }

  return { file, label: innerSource(document, link) };
};

const isLink = (node: Nodes) =>
  node.type === 'link' || node.type === 'linkReference' || node.type === 'definition';

const nodeSource = (document: MarkdownDocument, node: Nodes) =>
  document.source.slice(node.position?.start.offset, node.position?.end.offset);

const retiredNumbers = (document: MarkdownDocument): Set<string> => {
  const tables = sectionContent(document, 'Retired').filter((node) => node.type === 'table');
  const rows = tables.flatMap((table) => table.children.slice(1));
  const numbers = rows.flatMap((row) => row.children.slice(0, 1));

  return new Set(numbers.map((cell) => innerSource(document, cell)));
};

export const readAdrIndex = (text: string): AdrIndex => {
  const document = parseMarkdown(text);
  const entries: IndexEntry[] = [];
  const strayLinks: string[] = [];

  // An entry is a list item of the section itself or of another such item. A list inside any
  // other block, such as a block quote, holds no entries.
  const visit = (node: Nodes, mayHoldEntries: boolean): void => {
    if (isLink(node)) {
      strayLinks.push(nodeSource(document, node));

      return;
    }

    if (!('children' in node)) {
      return;
    }

    const entry = mayHoldEntries && node.type === 'listItem' ? entryOf(document, node) : undefined;
    const rest = entry === undefined ? node.children : node.children.slice(1);
    const isEntryContainer = node.type === 'list' || node.type === 'listItem';

    if (entry !== undefined) {
      entries.push(entry);
    }

    for (const child of rest) {
      visit(child, mayHoldEntries && isEntryContainer);
    }
  };

  for (const node of sectionContent(document, 'Index')) {
    visit(node, true);
  }

  return { entries, strayLinks, retiredNumbers: retiredNumbers(document) };
};
