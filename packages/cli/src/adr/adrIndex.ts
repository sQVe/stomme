import type { ListItem, Nodes } from 'mdast';

import { innerSource, nodeSource, parseMarkdown, plainText, sectionContent } from '../markdown.ts';
import type { MarkdownDocument } from '../markdown.ts';
import { adrNumber } from './adrFile.ts';

export interface IndexEntry {
  readonly file: string;
  readonly label: string;
  readonly line: number | undefined;
}

export interface StrayLink {
  readonly source: string;
  readonly line: number | undefined;
}

export interface AdrIndex {
  readonly entries: readonly IndexEntry[];
  readonly strayLinks: readonly StrayLink[];
  readonly retiredNumbers: ReadonlySet<string>;
}

const currentFolder = './';
const fragmentOrQuery = /[#?]/u;

// A comment is matched first at its start, so text or a tag inside it never matches on its own.
const commentOrText = /<!--[\s\S]*?-->|\S/gu;
const commentOrLinkTag = /<!--[\s\S]*?-->|<(?:a|area|img|link)\b/giu;
const backslashEscape = /\\[\s\S]/gu;

// A reference link without a definition parses as plain text.
const unresolvedReference = /\]\[|\]\(/u;

const isComment = (node: Nodes) =>
  node.type === 'html' &&
  [...node.value.matchAll(commentOrText)].every(([match]) => match.startsWith('<!--'));

const hasLinkTag = (html: string) =>
  [...html.matchAll(commentOrLinkTag)].some(([match]) => !match.startsWith('<!--'));

const entryOf = (document: MarkdownDocument, item: ListItem): IndexEntry | undefined => {
  const [paragraph] = item.children;

  if (paragraph?.type !== 'paragraph' || paragraph.children.length !== 1) {
    return undefined;
  }

  // An entry holds only its link. Nested entries and comments may follow it.
  if (!item.children.slice(1).every((child) => child.type === 'list' || isComment(child))) {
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

  return { file, label: innerSource(document, link), line: item.position?.start.line };
};

const linkTypes = new Set(['definition', 'image', 'imageReference', 'link', 'linkReference']);

const isLink = (document: MarkdownDocument, node: Nodes) => {
  if (node.type === 'html') {
    return hasLinkTag(node.value);
  }

  if (node.type === 'text') {
    const source = nodeSource(document, node).replaceAll(backslashEscape, '');

    return unresolvedReference.test(source);
  }

  return linkTypes.has(node.type);
};

const retiredNumbers = (document: MarkdownDocument): Set<string> => {
  const tables = sectionContent(document, 'Retired').filter((node) => node.type === 'table');
  const rows = tables.flatMap((table) => table.children.slice(1));
  const numbers = rows.flatMap((row) => row.children.slice(0, 1));

  return new Set(numbers.map((cell) => plainText(cell).trim()));
};

export const readAdrIndex = (text: string): AdrIndex => {
  const document = parseMarkdown(text);
  const entries: IndexEntry[] = [];
  const strayLinks: StrayLink[] = [];

  // An entry is a list item of the section itself or of another such item. A list inside any
  // other block, such as a block quote, holds no entries.
  const visit = (node: Nodes, mayHoldEntries: boolean): void => {
    if (isLink(document, node)) {
      strayLinks.push({ source: nodeSource(document, node), line: node.position?.start.line });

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
