import type { Html } from 'mdast';

import { endsItsLine, htmlComments, itemTextBeforeMarker, topLevelListItem } from './roleBlocks.ts';
import type { CommentContainer, LinePosition } from './roleBlocks.ts';

interface LineRange {
  readonly firstLine: number;
  readonly lastLine: number;
}

interface Marker {
  readonly directive: string;
  readonly start: LinePosition;
  readonly end: LinePosition;
}

const markerPattern = /^<!-- ocr:(?<directive>.*) -->$/u;
const nestedMessage = 'a skipped list item must be a top-level list item, not a nested one';
const misplacedItemMessage = 'an `ocr:skip` marker must end the last line of a list item';
const emptyItemMessage = 'a skipped list item must contain rule text';

// The marker a comment is when it ends its line, or undefined for any other comment.
const markerOf = (lines: readonly string[], { value, position }: Html): Marker | undefined => {
  const directive = markerPattern.exec(value.trim())?.groups?.directive;

  if (directive === undefined || position === undefined || !endsItsLine(lines, position)) {
    return undefined;
  }

  return { directive, start: position.start, end: position.end };
};

const requireStandaloneTopLevel = (
  lines: readonly string[],
  containers: readonly CommentContainer[],
  marker: Marker,
): void => {
  const line = lines[marker.start.line - 1] ?? '';
  const hasLeadingText = line.slice(0, marker.start.column - 1).trim() !== '';

  const isInvalid =
    containers.length > 0 || marker.start.line !== marker.end.line || hasLeadingText;

  if (isInvalid) {
    throw new Error(`an \`ocr:${marker.directive}\` marker must be on its own top-level line`);
  }
};

const itemRange = (
  lines: readonly string[],
  containers: readonly CommentContainer[],
  marker: Marker,
): LineRange => {
  const { position, content } = topLevelListItem(containers, nestedMessage, misplacedItemMessage);

  if (position.end.line !== marker.end.line) {
    throw new Error(misplacedItemMessage);
  }

  if (itemTextBeforeMarker(lines, content, marker.start) === '') {
    throw new Error(emptyItemMessage);
  }

  return { firstLine: position.start.line, lastLine: marker.end.line };
};

const applyMarker = (
  lines: readonly string[],
  containers: readonly CommentContainer[],
  marker: Marker,
  openStart: number | undefined,
  ranges: LineRange[],
): number | undefined => {
  if (marker.directive === 'skip:start') {
    requireStandaloneTopLevel(lines, containers, marker);

    if (openStart !== undefined) {
      throw new Error('a skip block cannot be nested inside another skip block');
    }

    return marker.start.line;
  }

  if (marker.directive === 'skip:end') {
    requireStandaloneTopLevel(lines, containers, marker);

    if (openStart === undefined) {
      throw new Error('an `ocr:skip:end` marker has no matching `ocr:skip:start`');
    }

    ranges.push({ firstLine: openStart, lastLine: marker.end.line });

    return undefined;
  }

  if (marker.directive === 'skip') {
    if (openStart === undefined) {
      ranges.push(itemRange(lines, containers, marker));
    }

    return openStart;
  }

  throw new Error(`unknown OCR marker \`ocr:${marker.directive}\``);
};

const skippedRanges = (text: string, lines: readonly string[]): LineRange[] => {
  const ranges: LineRange[] = [];
  let openStart: number | undefined;

  for (const { node, containers } of htmlComments(text)) {
    const marker = markerOf(lines, node);

    if (marker === undefined) {
      continue;
    }

    openStart = applyMarker(lines, containers, marker, openStart, ranges);
  }

  if (openStart !== undefined) {
    throw new Error('an `ocr:skip:start` marker has no matching `ocr:skip:end`');
  }

  return ranges;
};

const isBlank = (line: string): boolean => line.trim() === '';

const isSkipped = (ranges: readonly LineRange[], lineNumber: number): boolean =>
  ranges.some((range) => range.firstLine <= lineNumber && lineNumber <= range.lastLine);

const isRedundantBlankLine = (line: string, kept: readonly string[]): boolean => {
  const previous = kept.at(-1);
  const previousIsEmpty = previous === undefined || isBlank(previous);

  return isBlank(line) && previousIsEmpty;
};

const filterSkippedLines = (lines: readonly string[], ranges: readonly LineRange[]): string[] => {
  const kept: string[] = [];
  let justSkipped = false;

  for (const [index, line] of lines.entries()) {
    if (isSkipped(ranges, index + 1)) {
      justSkipped = true;

      continue;
    }

    if (justSkipped && isRedundantBlankLine(line, kept)) {
      continue;
    }

    justSkipped = false;
    kept.push(line);
  }

  if (justSkipped) {
    while (kept.length > 0 && isBlank(kept.at(-1) ?? '')) {
      kept.pop();
    }
  }

  return kept;
};

// Removes top-level list items ending in `<!-- ocr:skip -->` and top-level ranges delimited by
// `<!-- ocr:skip:start -->` and `<!-- ocr:skip:end -->`. Invalid markers throw because the guides
// are stomme's own text.
export const withoutOcrSkipped = (text: string): string => {
  if (text === '') {
    return '';
  }

  const hasTrailingNewline = text.endsWith('\n');
  const body = hasTrailingNewline ? text.slice(0, -1) : text;
  const lines = body.split('\n');
  const ranges = skippedRanges(text, lines);

  if (ranges.length === 0) {
    return text;
  }

  const kept = filterSkippedLines(lines, ranges);

  if (kept.length === 0) {
    return '';
  }

  const joined = kept.join('\n');

  return hasTrailingNewline ? `${joined}\n` : joined;
};
