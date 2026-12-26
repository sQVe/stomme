import type { Blockquote, Html, ListItem, Nodes } from 'mdast';

import { parseMarkdown } from '../markdown.ts';
import { isRole } from '../role.ts';

// A guide marks a rule for one role with `<!-- role:<role> -->` at the end of a top-level list
// item. The item is the block.
interface RoleBlock {
  readonly role: string;
  readonly text: string;
  readonly firstLine: number;
  readonly lastLine: number;
}

export interface LinePosition {
  readonly line: number;
  readonly column: number;
}

interface Marker {
  readonly role: string;
  readonly start: LinePosition;
  readonly end: LinePosition;
}

export type CommentContainer = Blockquote | ListItem;

export interface HtmlComment {
  readonly node: Html;
  readonly containers: readonly CommentContainer[];
}

const markerPattern = /^<!-- role:(?<role>.*) -->$/u;
const tabWidth = 4;
const nestedItem = 'a marked block is a top-level list item, not a nested one';
const notLastLine = 'a marked block is a list item whose marker ends its last line';

const collectComments = (
  node: Nodes,
  containers: readonly CommentContainer[],
  comments: HtmlComment[],
): void => {
  if (node.type === 'html') {
    comments.push({ node, containers });
  }

  if ('children' in node) {
    const isContainer = node.type === 'listItem' || node.type === 'blockquote';
    const inner = isContainer ? [...containers, node] : containers;

    for (const child of node.children) {
      collectComments(child, inner, comments);
    }
  }
};

export const htmlComments = (text: string): HtmlComment[] => {
  const comments: HtmlComment[] = [];

  collectComments(parseMarkdown(text).tree, [], comments);

  return comments;
};

export const endsItsLine = (
  lines: readonly string[],
  position: { readonly end: LinePosition },
): boolean => {
  const line = lines[position.end.line - 1] ?? '';

  return line.slice(position.end.column - 1).trim() === '';
};

// The width of a line start in columns, with a tab reaching the next tab stop.
const columnsOf = (lineStart: string): number => {
  let width = 0;

  for (const character of lineStart) {
    width += character === '\t' ? tabWidth - (width % tabWidth) : 1;
  }

  return width;
};

// Removes the indentation that the item's content column added, and writes the rest as spaces.
const dedent = (line: string, column: number): string => {
  const content = line.trimStart();
  const indent = columnsOf(line.slice(0, line.length - content.length));

  return content === '' ? '' : ' '.repeat(Math.max(indent - column, 0)) + content;
};

// The marker a comment is when it ends its line, or undefined for any other comment.
const markerOf = (lines: readonly string[], { value, position }: Html): Marker | undefined => {
  const role = markerPattern.exec(value.trim())?.groups?.role;

  if (role === undefined || position === undefined || !endsItsLine(lines, position)) {
    return undefined;
  }

  if (!isRole(role)) {
    throw new Error(`a block is marked for the unknown role \`${role}\``);
  }

  return { role, start: position.start, end: position.end };
};

// The lines from the item's content to its marker, without the list marker and the trailing marker.
export const itemTextBeforeMarker = (
  lines: readonly string[],
  content: LinePosition,
  marker: LinePosition,
): string => {
  const beforeMarker = (lines[marker.line - 1] ?? '').slice(0, marker.column - 1);
  const [first, ...rest] = [...lines.slice(content.line - 1, marker.line - 1), beforeMarker];
  const column = columnsOf(first.slice(0, content.column - 1));
  const body = [first.slice(content.column - 1), ...rest.map((line) => dedent(line, column))];

  return body.join('\n').trimEnd();
};

// Where the one list item around a marker starts and ends, and where its content starts.
export const topLevelListItem = (
  containers: readonly CommentContainer[],
  nestedMessage: string,
  misplacedMessage: string,
): {
  readonly position: { readonly start: LinePosition; readonly end: LinePosition };
  readonly content: LinePosition;
} => {
  const [item, ...nestedContainers] = containers;

  if (item?.type === 'blockquote' || nestedContainers.length > 0) {
    throw new Error(nestedMessage);
  }

  const position = item?.position;
  const content = item?.children.at(0)?.position?.start;

  if (position === undefined || content === undefined) {
    throw new Error(misplacedMessage);
  }

  return { position, content };
};

const blockOf = (
  lines: readonly string[],
  { node, containers }: HtmlComment,
): RoleBlock | undefined => {
  const marker = markerOf(lines, node);

  if (marker === undefined) {
    return undefined;
  }

  const { position, content } = topLevelListItem(containers, nestedItem, notLastLine);

  if (position.end.line !== marker.end.line) {
    throw new Error(notLastLine);
  }

  const text = itemTextBeforeMarker(lines, content, marker.start);

  if (text === '') {
    throw new Error('a marked block must contain rule text');
  }

  return {
    role: marker.role,
    text,
    firstLine: position.start.line,
    lastLine: marker.end.line,
  };
};

const roleBlocks = (text: string, lines: readonly string[]): RoleBlock[] =>
  htmlComments(text)
    .map((comment) => blockOf(lines, comment))
    .filter((block) => block !== undefined);

// Invalid marked blocks are defects because the guides are stomme's own text.
export const markedBlocks = (text: string, role: string): string[] =>
  roleBlocks(text, text.split('\n'))
    .filter((block) => block.role === role)
    .map((block) => block.text);

export const withoutMarkedBlocks = (text: string): string => {
  const lines = text.split('\n');
  const blocks = roleBlocks(text, lines);

  const isMarked = (line: number) =>
    blocks.some((block) => block.firstLine <= line && line <= block.lastLine);

  return lines.filter((_line, index) => !isMarked(index + 1)).join('\n');
};
