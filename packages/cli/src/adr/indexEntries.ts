import type { ListItem, Nodes, PhrasingContent } from 'mdast';

import { innerSource, nodeSource, parseMarkdown, plainText, sectionContent } from '../markdown.ts';
import type { MarkdownDocument } from '../markdown.ts';
import { adrNumber } from './file.ts';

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
// A retired cell may hold a prefix such as `ADR` before the four-digit number.
const adrNumberInText = /\b\d{4}\b/u;
const fragmentOrQuery = /[#?]/u;

const linkTags = new Set(['a', 'area', 'img', 'link']);

// Consume a tag prefix even when its closing > is missing so the next match can resume at <.
// Only a quoted value after an attribute name and = can carry the match across < or >.
const htmlToken =
  /<!--(?:-?>|[\s\S]*?-->)|<([A-Za-z][^\s/<>"'=]*)(?=[\s/>]|$)(?:[^\s/<>=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s<>]+))?|[\s/=]+)*(>)?|\S/gu;

// CommonMark escapes only ASCII punctuation.
const backslashEscape = /\\[!-/:-@[-`{-~]/gu;

// A reference link without a definition parses as plain text.
const unresolvedReference = /\]\[|\]\(/u;

const isCommentToken = (token: string) => token.startsWith('<!--');

const isComment = (node: Nodes) =>
  node.type === 'html' &&
  [...node.value.matchAll(htmlToken)].every(([token]) => isCommentToken(token));

const hasLinkTag = (html: string) =>
  [...html.matchAll(htmlToken)].some(
    ([, name, close]) =>
      close !== undefined && name !== undefined && linkTags.has(name.toLowerCase()),
  );

const isBlankText = (document: MarkdownDocument, node: PhrasingContent) => {
  if (node.type !== 'text') {
    return false;
  }

  const start = node.position?.start.offset;
  const end = node.position?.end.offset;

  if (start === undefined || end === undefined) {
    return false;
  }

  const source = document.source.slice(start, end);

  return /^[ \t\r\n]*$/u.test(source);
};

const isIgnorableInline = (document: MarkdownDocument, node: PhrasingContent) =>
  isComment(node) || isBlankText(document, node);

const entryOf = (document: MarkdownDocument, item: ListItem): IndexEntry | undefined => {
  const [paragraph] = item.children;

  if (paragraph?.type !== 'paragraph') {
    return undefined;
  }

  const content = paragraph.children.filter((child) => !isIgnorableInline(document, child));

  if (content.length !== 1) {
    return undefined;
  }

  // An entry holds only its link. Nested entries and comments may follow it.
  if (!item.children.slice(1).every((child) => child.type === 'list' || isComment(child))) {
    return undefined;
  }

  const [link] = content;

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
    const source = nodeSource(document, node).replaceAll(backslashEscape, ' ');

    return unresolvedReference.test(source);
  }

  return linkTypes.has(node.type);
};

const retiredNumbers = (document: MarkdownDocument): Set<string> => {
  const tables = sectionContent(document, 'Retired').filter((node) => node.type === 'table');
  const rows = tables.flatMap((table) => table.children.slice(1));
  const numbers = rows.flatMap((row) => row.children.slice(0, 1));

  const found = numbers.map((cell) => adrNumberInText.exec(plainText(cell))?.[0]);

  return new Set(found.filter((number) => number !== undefined));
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
