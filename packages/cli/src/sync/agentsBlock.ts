import { layerLabel } from '../layer.ts';
import { longestBacktickRun } from '../longestBacktickRun.ts';

export interface BlockSelection {
  readonly layers: readonly string[];
  readonly fullCheck: readonly string[];
}

export type BlockSearch =
  | { readonly kind: 'none' }
  | { readonly kind: 'found'; readonly start: number; readonly end: number }
  | {
      readonly kind: 'broken';
      readonly problem: 'duplicate' | 'reversed' | 'unpaired';
      readonly marker: 'end' | 'start';
    };

export const agentsFile = 'AGENTS.md';

const startMarker = '<!-- stomme:start -->';
const endMarker = '<!-- stomme:end -->';

// Characters a POSIX shell reads as part of a bare word.
const bareArgument = /^[\w%+,./:=@-]+$/u;

const shellReservedWords = new Set([
  '!',
  'case',
  'coproc',
  'do',
  'done',
  'elif',
  'else',
  'esac',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'select',
  'then',
  'time',
  'until',
  'while',
  '{',
  '}',
  '[[',
  ']]',
]);

const quoteArgument = (argument: string, index: number): string => {
  const readsAsSyntax = argument.includes('=') || shellReservedWords.has(argument);
  const mayStayBare = index !== 0 || !readsAsSyntax;

  return mayStayBare && bareArgument.test(argument)
    ? argument
    : `'${argument.replaceAll("'", String.raw`'\''`)}'`;
};

// A code span needs a fence longer than any backtick run inside it.
const codeSpan = (command: readonly string[]): string => {
  const text = command.map(quoteArgument).join(' ');
  const fence = '`'.repeat(longestBacktickRun(text) + 1);

  return `${fence}${text}${fence}`;
};

export const renderBlock = ({ layers, fullCheck }: BlockSelection): string => {
  const lines = [
    startMarker,
    '## Shared rules',
    '',
    `- Run the full check before finishing changes: ${codeSpan(fullCheck)}.`,
    '- Format with the `format` script in `package.json`.',
    '- Follow and record project decisions in [docs/adr](docs/adr/README.md). Edit an ADR in place when its details change.',
    '- Follow the shared ADRs in [docs/stomme/shared/adr](docs/stomme/shared/adr/README.md).',
    '- Comment only what the code cannot say. Never describe history.',
    '- Document decisions, not features. See [ADR 0001](docs/stomme/shared/adr/0001-documentation-scope.md).',
    '- Read [the general guide](docs/stomme/shared/coding.md).',
    '- Read [the TypeScript guide](docs/stomme/languages/typescript/guide.md).',
    '- Read [the structure guide](docs/stomme/shared/structure.md) when you add, move, or name code.',
    '- Read [the documentation guide](docs/stomme/shared/documentation.md) when you add or change a document or an ADR.',
    '- Read [the testing guide](docs/stomme/shared/testing.md) when you place or write a test.',
    '- Read [the ratchet guide](docs/stomme/shared/ratchet.md) for weakened tests and recorded violations.',
    '- Read [the compatibility guide](docs/stomme/shared/compatibility.md) when a program saves and reads back a file.',
    "- Never add, change or remove a law test in `tests/laws/` without the owner's approval.",
  ];

  for (const layer of layers) {
    lines.push(`- Read [the ${layerLabel(layer)} guide](docs/stomme/layers/${layer}/guide.md).`);
  }

  lines.push(endMarker);

  return `${lines.join('\n')}\n`;
};

const markerOf = (line: string): 'end' | 'start' | undefined => {
  const content = line.replace(/\r?\n$/u, '').replace(/\r$/u, '');

  if (content === startMarker) {
    return 'start';
  }

  return content === endMarker ? 'end' : undefined;
};

// Where each marker line starts and ends, in text order.
const markerLines = (text: string) => {
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;

  for (const line of text.split(/(?<=\n)/u)) {
    const marker = markerOf(line);

    if (marker === 'start') {
      starts.push(offset);
    }

    if (marker === 'end') {
      ends.push(offset + line.length);
    }

    offset += line.length;
  }

  return { starts, ends };
};

// The block runs from the start of the start marker's line to the end of the end marker's line.
export const findBlock = (text: string): BlockSearch => {
  const { starts, ends } = markerLines(text);
  const [start] = starts;
  const [end] = ends;

  if (starts.length > 1) {
    return { kind: 'broken', problem: 'duplicate', marker: 'start' };
  }

  if (ends.length > 1) {
    return { kind: 'broken', problem: 'duplicate', marker: 'end' };
  }

  if (start === undefined && end === undefined) {
    return { kind: 'none' };
  }

  if (start === undefined) {
    return { kind: 'broken', problem: 'unpaired', marker: 'end' };
  }

  if (end === undefined) {
    return { kind: 'broken', problem: 'unpaired', marker: 'start' };
  }

  return start < end
    ? { kind: 'found', start, end }
    : { kind: 'broken', problem: 'reversed', marker: 'end' };
};

export const replaceBlock = (
  text: string,
  search: Exclude<BlockSearch, { readonly kind: 'broken' }>,
  block: string,
): string => {
  if (search.kind === 'found') {
    return `${text.slice(0, search.start)}${block}${text.slice(search.end)}`;
  }

  const separator = text === '' || text.endsWith('\n') ? '' : '\n';

  return `${text}${separator}${block}`;
};
