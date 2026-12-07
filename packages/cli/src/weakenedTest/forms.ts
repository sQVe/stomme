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

// A `.skip.each` marker has no `(`, so it matches the tagged template form too.
const skips = [
  'it.skip(',
  'test.skip(',
  'describe.skip(',
  'suite.skip(',
  'xit(',
  'xtest(',
  'xdescribe(',
  'it.skip.each',
  'test.skip.each',
  'describe.skip.each',
  'suite.skip.each',
  ...effectRunners.map((runner) => `it.${runner}.skip(`),
];

const suppressions = [
  '// eslint-disable',
  '/* eslint-disable',
  '// oxlint-disable',
  '/* oxlint-disable',
  '// @ts-ignore',
  '// @ts-expect-error',
  '// @ts-nocheck',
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

// A `/` after a string starts a comment, since a string cannot be divided.
const argumentEnds = new Set(['', ',', ')', '/']);

// The quoted first argument after the first `(`. A backslash escapes the next character. A
// computed argument names no case, so the quote must end the argument or the line.
const caseName = (trimmed: string): string | undefined => {
  const rest = trimmed.slice(trimmed.indexOf('(') + 1).trimStart();
  const quote = rest[0] ?? '';

  if (!quotes.has(quote)) {
    return undefined;
  }

  let name = '';

  for (let index = 1; index < rest.length; index += 1) {
    const character = rest[index] ?? '';

    if (character === quote) {
      const after = rest.slice(index + 1).trimStart()[0] ?? '';

      return argumentEnds.has(after) ? name : undefined;
    }

    if (character === '\\') {
      index += 1;
      name += rest[index] ?? '';
    } else {
      name += character;
    }
  }

  return undefined;
};

export const caseDeclarations = (text: string): CaseDeclaration[] => {
  const declarations: CaseDeclaration[] = [];

  for (const [index, line] of text.split('\n').entries()) {
    const trimmed = line.trim();

    const name = caseStarts.some((start) => trimmed.startsWith(start))
      ? caseName(trimmed)
      : undefined;

    if (name !== undefined) {
      declarations.push({ name, line: index + 1 });
    }
  }

  return declarations;
};
