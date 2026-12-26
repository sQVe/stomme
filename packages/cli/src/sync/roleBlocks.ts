import { isRole } from '../role.ts';
import { htmlComments, markedListItem, trailingMarker } from './listItemMarker.ts';
import type { HtmlComment } from './listItemMarker.ts';

// A guide marks a rule for one role with `<!-- role:<role> -->` at the end of a top-level list
// item. The item is the block.
interface RoleBlock {
  readonly role: string;
  readonly text: string;
  readonly firstLine: number;
  readonly lastLine: number;
}

const markerPattern = /^<!-- role:(.*) -->$/u;

const roleMessages = {
  nested: 'a marked block is a top-level list item, not a nested one',
  misplaced: 'a marked block is a list item whose marker ends its last line',
  empty: 'a marked block must contain rule text',
};

const blockOf = (
  lines: readonly string[],
  { node, containers }: HtmlComment,
): RoleBlock | undefined => {
  const marker = trailingMarker(lines, node, markerPattern);

  if (marker === undefined) {
    return undefined;
  }

  if (!isRole(marker.value)) {
    throw new Error(`a block is marked for the unknown role \`${marker.value}\``);
  }

  const item = markedListItem(lines, containers, marker, roleMessages);

  return { role: marker.value, ...item };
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
