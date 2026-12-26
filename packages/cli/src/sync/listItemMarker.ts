import type { Blockquote, Html, ListItem, Nodes } from 'mdast';

import { parseMarkdown } from '../markdown.ts';

interface LinePosition {
  readonly line: number;
  readonly column: number;
}

export type CommentContainer = Blockquote | ListItem;

export interface HtmlComment {
  readonly node: Html;
  readonly containers: readonly CommentContainer[];
}

export interface TrailingMarker {
  readonly value: string;
  readonly start: LinePosition;
  readonly end: LinePosition;
}

export interface ListItemBlock {
  readonly text: string;
  readonly firstLine: number;
  readonly lastLine: number;
}

export interface ListItemMessages {
  readonly nested: string;
  readonly misplaced: string;
  readonly empty: string;
}

const tabWidth = 4;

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

const endsItsLine = (
  lines: readonly string[],
  position: { readonly end: LinePosition },
): boolean => {
  const line = lines[position.end.line - 1] ?? '';

  return line.slice(position.end.column - 1).trim() === '';
};

// The captured value of a comment matching `pattern` when it ends its line, or undefined otherwise.
export const trailingMarker = (
  lines: readonly string[],
  { value, position }: Html,
  pattern: RegExp,
): TrailingMarker | undefined => {
  const captured = pattern.exec(value.trim())?.[1];

  if (captured === undefined || position === undefined || !endsItsLine(lines, position)) {
    return undefined;
  }

  return { value: captured, start: position.start, end: position.end };
};

// The lines from the item's content to its marker, without the list marker and the trailing marker.
const itemTextBeforeMarker = (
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

export const markedListItem = (
  lines: readonly string[],
  containers: readonly CommentContainer[],
  marker: TrailingMarker,
  messages: ListItemMessages,
): ListItemBlock => {
  const [item, ...nestedContainers] = containers;

  if (item?.type === 'blockquote' || nestedContainers.length > 0) {
    throw new Error(messages.nested);
  }

  const position = item?.position;
  const content = item?.children.at(0)?.position?.start;

  if (position === undefined || content === undefined || position.end.line !== marker.end.line) {
    throw new Error(messages.misplaced);
  }

  const text = itemTextBeforeMarker(lines, content, marker.start);

  if (text === '') {
    throw new Error(messages.empty);
  }

  return { text, firstLine: position.start.line, lastLine: marker.end.line };
};
