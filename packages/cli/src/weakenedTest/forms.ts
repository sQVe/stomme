// Bounded text forms, not a parser for each test framework. A marker must start the trimmed line.

export interface Marker {
  readonly kind: 'skip' | 'suppression';
  readonly marker: string;
}

export interface CaseDeclaration {
  readonly name: string;
  readonly line: number;
}

// The runners of `@effect/vitest`, which the Effect guide requires for Effect tests.
const effectRunners = ['effect', 'live', 'scoped', 'scopedLive'];

const propertyOwners = ['it', 'test', ...effectRunners.map((runner) => `it.${runner}`)];

const propertySkips = [
  'prop.skip(',
  ...propertyOwners.flatMap((owner) => [`${owner}.prop.skip(`, `${owner}.skip.prop(`]),
];

const propertyCaseStarts = [
  'prop(',
  'prop.skip(',
  'prop.only(',
  ...propertyOwners.flatMap((owner) => [
    `${owner}.prop(`,
    `${owner}.prop.skip(`,
    `${owner}.prop.only(`,
    `${owner}.skip.prop(`,
    `${owner}.only.prop(`,
  ]),
];

const skippedTables = ['it', 'test', 'describe', 'suite'].flatMap((runner) => [
  `${runner}.skip.each(`,
  `${runner}.skip.each\``,
]);

const todoSkips = [
  ...['it', 'test', 'describe', 'suite'].map((runner) => `${runner}.todo(`),
  ...effectRunners.map((runner) => `it.${runner}.todo(`),
];

const skips = [
  'it.skip(',
  'test.skip(',
  'describe.skip(',
  'suite.skip(',
  'xit(',
  'xtest(',
  'xdescribe(',
  ...skippedTables,
  ...effectRunners.map((runner) => `it.${runner}.skip(`),
  ...propertySkips,
  ...todoSkips,
];

const suppressions = [
  '// eslint-disable',
  '/* eslint-disable',
  '// oxlint-disable',
  '/* oxlint-disable',
  '// @ts-ignore',
  '// @ts-expect-error',
  '// @ts-nocheck',
  '// Stryker disable',
  '/* Stryker disable',
];

const caseStarts = [
  'it(',
  'test(',
  'it.skip(',
  'test.skip(',
  'it.only(',
  'test.only(',
  'xit(',
  'xtest(',
  ...effectRunners.flatMap((runner) => [
    `it.${runner}(`,
    `it.${runner}.skip(`,
    `it.${runner}.only(`,
  ]),
  ...propertyCaseStarts,
];

export const addedMarker = (line: string): Marker | undefined => {
  const trimmed = line.trim();
  const skip = skips.find((marker) => trimmed.startsWith(marker));

  if (skip !== undefined) {
    return { kind: 'skip', marker: skip };
  }

  const suppression = suppressions.find((marker) => trimmed.startsWith(marker));

  return suppression === undefined ? undefined : { kind: 'suppression', marker: suppression };
};

const quotes = new Set(["'", '"']);

const argumentEnds = new Set(['', ',', ')']);

// Skips trailing whitespace and inline comments on the same line after a quoted argument.
const nextToken = (rest: string): string => {
  let remaining = rest.trimStart();

  while (remaining.startsWith('/*')) {
    const close = remaining.indexOf('*/', 2);

    if (close === -1) {
      return '';
    }

    remaining = remaining.slice(close + 2).trimStart();
  }

  return remaining.startsWith('//') ? '' : (remaining[0] ?? '');
};

// A quoted string literal at the start of an argument. A backslash escapes the next character. A
// computed argument names no case, so the quote must end the argument or the line.
const quotedArgument = (argument: string): string | undefined => {
  const quote = argument[0] ?? '';

  if (!quotes.has(quote)) {
    return undefined;
  }

  let name = '';

  for (let index = 1; index < argument.length; index += 1) {
    const character = argument[index] ?? '';

    if (character === quote) {
      const after = nextToken(argument.slice(index + 1));

      return argumentEnds.has(after) ? name : undefined;
    }

    if (character === '\\') {
      index += 1;
      name += argument[index] ?? '';
    } else {
      name += character;
    }
  }

  return undefined;
};

// The quoted first argument after the first `(`, or on the next line when the call line ends at
// the opening parenthesis.
const caseName = (trimmed: string, nextLine: string | undefined): string | undefined => {
  const rest = trimmed.slice(trimmed.indexOf('(') + 1).trimStart();
  const argument = rest === '' ? (nextLine?.trim() ?? '') : rest;

  return quotedArgument(argument);
};

export const caseDeclarations = (text: string): CaseDeclaration[] => {
  const declarations: CaseDeclaration[] = [];
  const lines = text.split('\n');

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();

    const name = caseStarts.some((start) => trimmed.startsWith(start))
      ? caseName(trimmed, lines[index + 1])
      : undefined;

    if (name !== undefined) {
      declarations.push({ name, line: index + 1 });
    }
  }

  return declarations;
};
