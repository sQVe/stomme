import { htmlComments, markedListItem, trailingMarker } from './listItemMarker.ts';
import type { CommentContainer, TrailingMarker } from './listItemMarker.ts';

interface LineRange {
  readonly firstLine: number;
  readonly lastLine: number;
}

interface MarkerStep {
  readonly openStart: number | undefined;
  readonly range?: LineRange;
}

const markerPattern = /^<!-- ocr:(.*) -->$/u;

const skipMessages = {
  nested: 'a skipped list item must be a top-level list item, not a nested one',
  misplaced: 'an `ocr:skip` marker must end the last line of a list item',
  empty: 'a skipped list item must contain rule text',
};

const requireStandaloneTopLevel = (
  lines: readonly string[],
  containers: readonly CommentContainer[],
  marker: TrailingMarker,
): void => {
  const line = lines[marker.start.line - 1] ?? '';
  const hasLeadingText = line.slice(0, marker.start.column - 1).trim() !== '';

  const isInvalid =
    containers.length > 0 || marker.start.line !== marker.end.line || hasLeadingText;

  if (isInvalid) {
    throw new Error(`an \`ocr:${marker.value}\` marker must be on its own top-level line`);
  }
};

const applyMarker = (
  lines: readonly string[],
  containers: readonly CommentContainer[],
  marker: TrailingMarker,
  openStart: number | undefined,
): MarkerStep => {
  if (marker.value === 'skip:start') {
    requireStandaloneTopLevel(lines, containers, marker);

    if (openStart !== undefined) {
      throw new Error('a skip block cannot be nested inside another skip block');
    }

    return { openStart: marker.start.line };
  }

  if (marker.value === 'skip:end') {
    requireStandaloneTopLevel(lines, containers, marker);

    if (openStart === undefined) {
      throw new Error('an `ocr:skip:end` marker has no matching `ocr:skip:start`');
    }

    return { openStart: undefined, range: { firstLine: openStart, lastLine: marker.end.line } };
  }

  if (marker.value === 'skip') {
    if (openStart !== undefined) {
      return { openStart };
    }

    const { firstLine, lastLine } = markedListItem(lines, containers, marker, skipMessages);

    return { openStart, range: { firstLine, lastLine } };
  }

  throw new Error(`unknown OCR marker \`ocr:${marker.value}\``);
};

const skippedRanges = (text: string, lines: readonly string[]): LineRange[] => {
  const ranges: LineRange[] = [];
  let openStart: number | undefined;

  for (const { node, containers } of htmlComments(text)) {
    const marker = trailingMarker(lines, node, markerPattern);

    if (marker === undefined) {
      continue;
    }

    const step = applyMarker(lines, containers, marker, openStart);

    openStart = step.openStart;

    if (step.range !== undefined) {
      ranges.push(step.range);
    }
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
